package cc.infoq.blackbox;

import cc.infoq.common.encrypt.core.EncryptorManager;
import cc.infoq.common.encrypt.enumd.AlgorithmType;
import cc.infoq.common.encrypt.enumd.EncodeType;
import cc.infoq.common.encrypt.interceptor.MybatisDecryptInterceptor;
import cc.infoq.common.encrypt.interceptor.MybatisEncryptInterceptor;
import cc.infoq.common.encrypt.properties.EncryptorProperties;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.session.Configuration;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactoryBuilder;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;
import org.h2.jdbcx.JdbcDataSource;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** 字段加密：库里必须是密文，业务代码看到的始终是明文，加密不了就不能写入。 */
@Tag("dev")
class FieldEncryptionTest {

    public interface ContactMapper {
        @Insert("insert into contact values (#{id}, #{name}, #{phone}, #{card})")
        int insert(SecretContact contact);

        @Insert("<script>insert into contact values <foreach collection='list' item='i' separator=','>(#{i.id}, #{i.name}, #{i.phone}, #{i.card})</foreach></script>")
        int insertAll(List<SecretContact> contacts);

        @Update("update contact set phone = #{contact.phone} where id = #{id}")
        int update(@Param("id") Long id, @Param("contact") SecretContact contact);

        @Select("select * from contact where id = #{id}")
        SecretContact find(Long id);

        @Select("select * from contact where phone = #{phone}")
        List<SecretContact> findByPhone(SecretContact example);

        @Select("select phone, card from contact order by id")
        List<SecretContact> secrets();

        @Select("select name from contact where name = #{name}")
        List<String> names(String name);

        @Select("select id, phone from contact order by id")
        List<Map<String, Object>> raw();
    }

    private final EncryptorProperties properties = new EncryptorProperties();
    private JdbcTemplate jdbc;
    private SqlSession session;
    private ContactMapper mapper;

    @BeforeEach
    void open() {
        properties.setAlgorithm(AlgorithmType.BASE64);
        properties.setEncode(EncodeType.BASE64);
        JdbcDataSource source = new JdbcDataSource();
        source.setURL("jdbc:h2:mem:" + UUID.randomUUID() + ";DB_CLOSE_DELAY=-1");
        jdbc = new JdbcTemplate(source);
        jdbc.execute("create table contact (id bigint, name varchar(50), phone varchar(200), card varchar(200))");
        Configuration configuration = new Configuration(new Environment("test", new JdbcTransactionFactory(), source));
        EncryptorManager manager = new EncryptorManager("cc.infoq.blackbox");
        configuration.addInterceptor(new MybatisEncryptInterceptor(manager, properties));
        configuration.addInterceptor(new MybatisDecryptInterceptor(manager, properties));
        configuration.addMapper(ContactMapper.class);
        session = new SqlSessionFactoryBuilder().build(configuration).openSession(true);
        mapper = session.getMapper(ContactMapper.class);
    }

    @AfterEach
    void close() {
        session.close();
        jdbc.execute("shutdown");
    }

    private static SecretContact contact(long id, String phone, String card) {
        SecretContact contact = new SecretContact();
        contact.setId(id);
        contact.setName("n" + id);
        contact.setPhone(phone);
        contact.setCard(card);
        return contact;
    }

    private String stored(String column, long id) {
        return jdbc.queryForObject("select " + column + " from contact where id = ?", String.class, id);
    }

    @Test
    void savedValuesAreCipherTextWhileCallersKeepPlainText() {
        SecretContact contact = contact(1, "13800000000", "6222");
        mapper.insert(contact);
        assertThat(contact).isEqualTo(contact(1, "13800000000", "6222"));
        assertThat(stored("name", 1)).isEqualTo("n1");
        assertThat(stored("phone", 1)).isEqualTo("ENC_MTM4MDAwMDAwMDA=");
        assertThat(stored("card", 1)).matches("ENC_[0-9a-f]{32}");
        assertThat(mapper.find(1L)).isEqualTo(contact);

        contact.setPhone("13900000000");
        mapper.update(1L, contact);
        assertThat(contact.getPhone()).isEqualTo("13900000000");
        assertThat(stored("phone", 1)).isEqualTo("ENC_MTM5MDAwMDAwMDA=");
        assertThat(mapper.findByPhone(contact)).containsExactly(contact);
        assertThat(contact.getPhone()).isEqualTo("13900000000");
    }

    @Test
    void batchesAndEmptyValues() {
        SecretContact twin = contact(1, "1", null);
        mapper.insertAll(List.of(twin, contact(1, "1", null), contact(2, null, null), contact(3, "", "3")));
        assertThat(jdbc.queryForList("select phone from contact", String.class)).containsExactly("ENC_MQ==", "ENC_MQ==", null, "ENC_");
        assertThat(twin.getPhone()).isEqualTo("1");
        assertThat(mapper.find(3L).getPhone()).isEmpty();
        assertThat(mapper.names("n1")).containsExactly("n1", "n1");
        assertThat(mapper.names("none")).isEmpty();
        assertThat(mapper.raw().getFirst().get("PHONE")).isEqualTo("ENC_MQ==");
    }

    @Test
    void emptyFirstRowsDoNotStopDecryption() {
        mapper.insert(contact(1, null, null));
        mapper.insert(contact(2, "13800000000", null));
        List<SecretContact> rows = mapper.secrets();
        assertThat(rows.getFirst()).isNull();
        assertThat(rows.getLast().getPhone()).isEqualTo("13800000000");
    }

    @Test
    void valuesThatCannotBeEncryptedAreNotSavedAsPlainText() {
        properties.setAlgorithm(AlgorithmType.AES);
        properties.setPassword("short");
        SecretContact contact = contact(1, "13800000000", null);
        assertThatThrownBy(() -> mapper.insert(contact)).rootCause().hasMessageContaining("AES");
        assertThat(jdbc.queryForObject("select count(*) from contact", Long.class)).isZero();
        assertThat(contact.getPhone()).isEqualTo("13800000000");
    }

    @Test
    void oldPlainTextAndForeignCipherTextStayReadable() {
        jdbc.update("insert into contact values (1, 'old', '13800000000', 'ENC_zz')");
        assertThat(mapper.find(1L).getPhone()).isEqualTo("13800000000");
        assertThat(mapper.find(1L).getCard()).isEqualTo("ENC_zz");
    }
}
