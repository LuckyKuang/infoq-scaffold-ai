package cc.infoq.blackbox.support;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;
import java.util.stream.Stream;

/**
 * 用仓库 {@code sql/} 下的真实发布脚本初始化测试库，使测试使用与生产一致的列、长度、唯一约束和基线数据。
 *
 * <p>MySQL 原样执行脚本；H2 只转换它不支持的方言，不改写业务数据。脚本只读，不会被修改。
 */
public final class FrozenSchema {

    private static final String BASELINE = "baseline";
    private static final Pattern CHARSET = Pattern.compile("(?i) CHARACTER SET \\w+| COLLATE[= ]\\w+");
    private static final Pattern COMMENT = Pattern.compile("(?i) COMMENT[= ]?\\s*'(?:[^']|'')*'");
    private static final Pattern PLAIN_INDEX = Pattern.compile("(?im)^\\s*KEY `\\w+` \\([^)]*\\),?\\s*$");
    private static final Pattern UNIQUE_KEY = Pattern.compile("(?i)UNIQUE KEY `(\\w+)`");

    private FrozenSchema() {
    }

    public static void install(Connection connection) throws SQLException {
        if (isMySql(connection)) {
            installMySql(connection);
            return;
        }
        try (Statement statement = connection.createStatement()) {
            if (connection.getMetaData().getSchemas(null, BASELINE).next()) {
                throw new IllegalStateException("a second application context was started in this JVM; every blackbox test must share the one defined by @BlackboxTest");
            }
            statement.execute("CREATE ALIAS IF NOT EXISTS FIND_IN_SET FOR \"" + FrozenSchema.class.getName() + ".findInSet\"");
            for (Path script : scripts()) {
                for (String sql : split(read(script), true)) {
                    String converted = convert(sql);
                    if (!converted.isBlank()) {
                        statement.execute(converted);
                    }
                }
            }
            statement.execute("CREATE SCHEMA " + BASELINE);
            for (String table : tables(connection)) {
                statement.execute("CREATE TABLE " + BASELINE + "." + table + " AS SELECT * FROM PUBLIC." + table);
            }
        }
    }

    /** 用例会清空整个库，所以只接受名称以 blackbox_ 开头的空库，避免误连开发库或生产库。 */
    private static void installMySql(Connection connection) throws SQLException {
        String database = connection.getCatalog();
        if (database == null || !database.startsWith("blackbox_") || !mySqlTables(connection).isEmpty()) {
            throw new IllegalStateException("blackbox tests erase their database and only accept an empty one named blackbox_*, but got " + database);
        }
        try (Statement statement = connection.createStatement()) {
            for (Path script : scripts()) {
                for (String sql : split(read(script), false)) {
                    if (!sql.isBlank()) {
                        statement.execute(sql);
                    }
                }
            }
            statement.execute("CREATE DATABASE `" + database + "_baseline`");
            for (String table : mySqlTables(connection)) {
                statement.execute("CREATE TABLE `" + database + "_baseline`.`" + table + "` AS SELECT * FROM `" + table + "`");
            }
        }
        Runtime.getRuntime().addShutdownHook(new Thread(() -> dropMySql(database)));
    }

    private static void restoreMySql(Connection connection) throws SQLException {
        String baseline = connection.getCatalog() + "_baseline";
        try (Statement statement = connection.createStatement()) {
            statement.execute("SET FOREIGN_KEY_CHECKS = 0");
            for (String table : mySqlTables(connection)) {
                statement.addBatch("DELETE FROM `" + table + "`");
                statement.addBatch("INSERT INTO `" + table + "` SELECT * FROM `" + baseline + "`.`" + table + "`");
            }
            statement.executeBatch();
            statement.execute("SET FOREIGN_KEY_CHECKS = 1");
        }
    }

    private static void dropMySql(String database) {
        try (Connection connection = java.sql.DriverManager.getConnection(System.getenv("BLACKBOX_DATABASE_URL").replace("${PID}", String.valueOf(ProcessHandle.current().pid())),
            System.getenv("BLACKBOX_DATABASE_USERNAME"), System.getenv("BLACKBOX_DATABASE_PASSWORD")); Statement statement = connection.createStatement()) {
            statement.execute("DROP DATABASE `" + database + "_baseline`");
            statement.execute("DROP DATABASE `" + database + "`");
        } catch (SQLException e) {
            System.err.println("cannot drop " + database + ": " + e.getMessage());
        }
    }

    private static boolean isMySql(Connection connection) throws SQLException {
        return "MySQL".equals(connection.getMetaData().getDatabaseProductName());
    }

    private static List<String> mySqlTables(Connection connection) throws SQLException {
        List<String> tables = new ArrayList<>();
        try (Statement statement = connection.createStatement();
             ResultSet rows = statement.executeQuery("SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE() ORDER BY table_name")) {
            while (rows.next()) {
                tables.add(rows.getString(1));
            }
        }
        return tables;
    }

    /** 恢复到发布脚本的初始数据，保证用例之间互不影响。 */
    public static void restore(Connection connection) throws SQLException {
        if (isMySql(connection)) {
            restoreMySql(connection);
            return;
        }
        try (Statement statement = connection.createStatement()) {
            statement.execute("SET REFERENTIAL_INTEGRITY FALSE");
            for (String table : tables(connection)) {
                statement.addBatch("TRUNCATE TABLE PUBLIC." + table);
                statement.addBatch("INSERT INTO PUBLIC." + table + " SELECT * FROM " + BASELINE + "." + table);
            }
            statement.executeBatch();
            statement.execute("SET REFERENTIAL_INTEGRITY TRUE");
        }
    }

    /** MySQL FIND_IN_SET 语义：返回从 1 开始的位置，不存在返回 0，任一参数为 NULL 返回 NULL。 */
    public static Integer findInSet(String value, String list) {
        if (value == null || list == null) {
            return null;
        }
        return List.of(list.split(",", -1)).indexOf(value) + 1;
    }

    private static List<String> tables(Connection connection) throws SQLException {
        List<String> tables = new ArrayList<>();
        try (ResultSet rows = connection.getMetaData().getTables(null, "PUBLIC", "%", new String[]{"TABLE", "BASE TABLE"})) {
            while (rows.next()) {
                tables.add("\"" + rows.getString("TABLE_NAME") + "\"");
            }
        }
        if (tables.isEmpty()) {
            try (ResultSet rows = connection.getMetaData().getTables(null, "public", "%", new String[]{"TABLE", "BASE TABLE"})) {
                while (rows.next()) {
                    tables.add("\"" + rows.getString("TABLE_NAME") + "\"");
                }
            }
        }
        return tables;
    }

    private static List<Path> scripts() {
        Path directory = repositoryRoot().resolve("sql");
        try (Stream<Path> files = Files.list(directory)) {
            List<Path> updates = files.filter(file -> file.getFileName().toString().matches("infoq_scaffold_update_\\d{8}.*\\.sql"))
                .sorted().toList();
            List<Path> scripts = new ArrayList<>();
            scripts.add(directory.resolve("infoq_scaffold_3.0.0.sql"));
            scripts.addAll(updates);
            return scripts;
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    static Path repositoryRoot() {
        Path current = Path.of("").toAbsolutePath();
        while (current != null && !Files.isRegularFile(current.resolve("sql/infoq_scaffold_3.0.0.sql"))) {
            current = current.getParent();
        }
        if (current == null) {
            throw new IllegalStateException("cannot locate sql/infoq_scaffold_3.0.0.sql from " + Path.of("").toAbsolutePath());
        }
        return current;
    }

    private static String read(Path script) {
        try {
            return Files.readString(script, StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    static List<String> split(String script, boolean standardEscapes) {
        List<String> statements = new ArrayList<>();
        StringBuilder current = new StringBuilder();
        boolean quoted = false;
        for (String line : script.split("\\R")) {
            if (!quoted && line.stripLeading().startsWith("--")) {
                continue;
            }
            for (int i = 0; i < line.length(); i++) {
                char c = line.charAt(i);
                if (c == '\\' && quoted && i + 1 < line.length()) {
                    char next = line.charAt(++i);
                    if (!standardEscapes) {
                        current.append(c).append(next);
                        continue;
                    }
                    // MySQL 反斜杠转义转换为标准 SQL
                    current.append(next == '\'' ? "''" : next == 'n' ? "\n" : String.valueOf(next));
                    continue;
                }
                if (c == '\'') {
                    quoted = !quoted;
                }
                if (c == ';' && !quoted) {
                    statements.add(current.toString().strip());
                    current.setLength(0);
                } else {
                    current.append(c);
                }
            }
            current.append('\n');
        }
        if (!current.toString().isBlank()) {
            statements.add(current.toString().strip());
        }
        return statements;
    }

    static String convert(String sql) {
        String head = sql.toUpperCase(java.util.Locale.ROOT);
        if (head.isEmpty() || head.startsWith("SET NAMES") || head.startsWith("SET FOREIGN_KEY_CHECKS")
            || head.equals("BEGIN") || head.equals("COMMIT")) {
            return "";
        }
        if (!head.startsWith("CREATE TABLE")) {
            return sql.replaceFirst("(?i)^(SET @\\w+ = )IF\\(", "$1CASEWHEN(");
        }
        String converted = COMMENT.matcher(CHARSET.matcher(sql).replaceAll("")).replaceAll("");
        converted = PLAIN_INDEX.matcher(converted).replaceAll("");
        converted = UNIQUE_KEY.matcher(converted).replaceAll("CONSTRAINT `$1` UNIQUE");
        converted = converted.replaceAll("(?i) USING BTREE", "").replaceAll("(?i) UNSIGNED", "")
            .replaceAll("(?is)\\)\\s*ENGINE=.*$", ")").replaceAll(",\\s*\\)$", "\n)");
        if (head.contains("QRTZ_")) {
            // MySQL 驱动把 Quartz 布尔参数写成 0/1，H2 需要真正的布尔列
            converted = converted.replaceAll("(?i) varchar\\(1\\)", " boolean");
        }
        return converted;
    }
}
