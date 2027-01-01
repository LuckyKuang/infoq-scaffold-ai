package cc.infoq.blackbox;

import cc.infoq.blackbox.support.Api;
import cc.infoq.blackbox.support.BlackboxCase;
import cc.infoq.blackbox.support.ObjectStorageStub;
import cc.infoq.common.exception.ServiceException;
import cc.infoq.common.service.OssService;
import cc.infoq.system.service.SysOssConfigService;
import cc.infoq.system.service.SysOssService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** 依据 docs/specs/file-storage/spec.md：上传、访问地址、下载、删除与存储配置切换。 */
class FileStorageTest extends BlackboxCase {

    @Autowired
    private SysOssConfigService configs;
    @Autowired
    private SysOssService files;
    @Autowired
    private OssService lookup;

    private ObjectStorageStub storage;

    @BeforeEach
    void storage() {
        storage = new ObjectStorageStub();
        jdbc.update("update sys_oss_config set endpoint = ?, access_policy = '1' where oss_config_id in (1, 5)", storage.endpoint());
        configs.init();
    }

    @AfterEach
    void stop() {
        storage.close();
    }

    private Api.Reply upload(String name, String content) {
        return admin.upload("POST", "/resource/oss/upload", "file", name, "text/plain", content.getBytes(StandardCharsets.UTF_8));
    }

    private long uploaded(String name, String content) {
        Api.Reply reply = upload(name, content);
        ok(reply);
        return Long.parseLong(reply.data().path("ossId").asString());
    }

    @Test
    void uploadStoresTheObjectAndReturnsItsPublicAddress() {
        Api.Reply reply = upload("报告.txt", "hello");
        ok(reply);
        assertThat(reply.data().path("fileName").asString()).isEqualTo("报告.txt");
        assertThat(reply.data().path("ossId").isString()).isTrue();
        Map<String, Object> file = row("select * from sys_oss where oss_id = ?", reply.data().path("ossId").asString());
        assertThat(file).containsEntry("original_name", "报告.txt").containsEntry("file_suffix", ".txt").containsEntry("service", "minio").containsEntry("create_by", 1L);
        assertThat((String) file.get("file_name")).matches("\\d{4}/\\d{2}/\\d{2}/[0-9a-f]{32}\\.txt");
        assertThat(String.valueOf(file.get("ext1"))).contains("\"fileSize\":5").contains("text/plain");
        String url = reply.data().path("url").asString();
        assertThat(url).isEqualTo("http://" + storage.endpoint() + "/infoq/" + file.get("file_name")).isEqualTo(file.get("url"));
        assertThat(storage.objects.get("/infoq/" + file.get("file_name"))).isEqualTo("hello".getBytes());
        assertThat(storage.contentTypes.get("/infoq/" + file.get("file_name"))).isEqualTo("text/plain");
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {"README | ''", "archive.tar.gz | .gz", ".env | .env", "name. | ."})
    void suffixIsTheRealExtension(String name, String suffix) {
        long id = uploaded(name, "x");
        assertThat(value("select file_suffix from sys_oss where oss_id = ?", String.class, id)).isEqualTo(suffix);
        assertThat(value("select file_name from sys_oss where oss_id = ?", String.class, id)).matches(".*/[0-9a-f]{32}" + suffix.replace(".", "\\."));
    }

    @Test
    void uploadRejectsEmptyFilesAndOversizedNamesBeforeTouchingStorage() {
        rejected(upload("empty.txt", ""), "上传文件不能为空");
        rejected(upload("a.verylongextension", "x"), "扩展名长度不能超过9个字符");
        rejected(upload("n".repeat(252) + ".txt", "x"), "文件名长度不能超过255个字符");
        assertThat(storage.objects).isEmpty();
        assertThat(count("select count(*) from sys_oss")).isZero();
        uploaded("n".repeat(251) + ".txt", "x");
        uploaded("a.123456789", "x");
    }

    @Test
    void uploadFailureLeavesNoRecord() {
        storage.failing = true;
        rejected(upload("a.txt", "x"), "上传文件失败");
        assertThat(count("select count(*) from sys_oss")).isZero();
    }

    @Test
    void uploadingALocalFileRecordsItsSize(@org.junit.jupiter.api.io.TempDir Path folder) throws Exception {
        accounts.actAs(1L);
        Path source = Files.writeString(folder.resolve("local.png"), "picture");
        var file = files.upload(source.toFile());
        assertThat(file.getFileSuffix()).isEqualTo(".png");
        assertThat(value("select ext1 from sys_oss", String.class)).contains("\"fileSize\":7");
        assertThat(storage.objects.values()).singleElement().isEqualTo("picture".getBytes());
        assertThat(storage.contentTypes.values()).singleElement().isEqualTo("image/png");
        assertThatThrownBy(() -> files.upload(folder.resolve("missing.png").toFile())).isInstanceOf(ServiceException.class).hasMessage("上传文件不能为空");
        assertThatThrownBy(() -> files.upload(Files.createFile(folder.resolve("zero.png")).toFile())).hasMessage("上传文件不能为空");
        assertThatThrownBy(() -> files.upload(folder.toFile())).hasMessage("上传文件不能为空");
        assertThatThrownBy(() -> files.upload((java.io.File) null)).hasMessage("上传文件不能为空");
    }

    @Test
    void privateBucketsReturnShortLivedSignedAddresses() {
        long id = uploaded("secret.txt", "top");
        jdbc.update("update sys_oss_config set access_policy = '0' where oss_config_id = 1");
        configs.init();
        String url = admin.get("/resource/oss/listByIds/" + id).data().path(0).path("url").asString();
        assertThat(url).contains("X-Amz-Signature=").contains("X-Amz-Expires=120");
        assertThat(lookup.selectByIds(String.valueOf(id))).singleElement().satisfies(file -> assertThat(file.getUrl()).contains("X-Amz-Expires=120"));
        assertThat(admin.get("/resource/oss/list").rows().path(0).path("url").asString()).contains("X-Amz-Expires=120");
        assertThat(value("select url from sys_oss where oss_id = ?", String.class, id)).doesNotContain("X-Amz");
    }

    @Test
    void batchLookupKeepsRequestedOrderAndSkipsMissingFiles() {
        long first = uploaded("1.txt", "1");
        long second = uploaded("2.txt", "2");
        assertThat(texts(admin.get("/resource/oss/listByIds/" + second + ",999," + first).data(), "originalName")).containsExactly("2.txt", "1.txt");
        assertThat(lookup.selectUrlByIds(second + "," + first).split(",")).hasSize(2);
        assertThat(lookup.selectUrlByIds("")).isEmpty();
        assertThat(lookup.selectByIds(first + ",999")).singleElement().satisfies(file -> assertThat(file.getOriginalName()).isEqualTo("1.txt"));
        assertThat(lookup.selectByIds("")).isEmpty();
        assertThat(files.listByIds(List.of())).isEmpty();
    }

    @Test
    void unresolvableAddressesFailExplicitlyInsteadOfReturningBrokenLinks() {
        long id = uploaded("1.txt", "1");
        jdbc.update("update sys_oss set service = 'removed' where oss_id = ?", id);
        rejected(admin.get("/resource/oss/listByIds/" + id), "获取OSS访问地址失败，ossId: " + id);
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
        "?fileName=2026/01         | a.txt",
        "?originalName=b           | b.png",
        "?fileSuffix=.png          | b.png",
        "?service=minio            | a.txt,b.png",
        "?service=qiniu            | ''",
        "?createBy=7               | b.png",
        "?url=http://x/a           | a.txt",
        "?params%5BbeginCreateTime%5D=2026-02-01 00:00:00&params%5BendCreateTime%5D=2026-02-02 00:00:00 | b.png"
    })
    void listFilters(String query, String expected) {
        jdbc.update("insert into sys_oss(oss_id, file_name, original_name, file_suffix, url, service, create_by, create_time) values (1, '2026/01/x.txt', 'a.txt', '.txt', 'http://x/a', 'minio', 1, '2026-01-01 00:00:00'), (2, '2026/02/y.png', 'b.png', '.png', 'http://x/b', 'minio', 7, '2026-02-01 00:00:00')");
        assertThat(texts(admin.get("/resource/oss/list" + query).rows(), "originalName")).containsExactly(expected.isEmpty() ? new String[0] : expected.split(","));
    }

    @Test
    void downloadStreamsTheOriginalFile() {
        long id = uploaded("下载 文件.txt", "content");
        Api.Reply reply = admin.get("/resource/oss/download/" + id);
        assertThat(reply.status()).isEqualTo(200);
        assertThat(reply.text()).isEqualTo("content");
        assertThat(reply.raw().headers().firstValue("Content-Disposition").orElse("")).contains("attachment").contains("%E4%B8%8B%E8%BD%BD%20%E6%96%87%E4%BB%B6.txt");
        assertThat(reply.raw().headers().firstValue("Content-Length")).contains("7");
        assertThat(reply.raw().headers().firstValue("Content-Type").orElse("")).startsWith("application/octet-stream");
        rejected(admin.get("/resource/oss/download/999"), "文件数据不存在");
    }

    @Test
    void downloadOfAnObjectMissingInStorageFails() {
        long id = uploaded("a.txt", "x");
        storage.objects.clear();
        rejected(admin.get("/resource/oss/download/" + id), "文件下载失败");
    }

    @Test
    void deleteRemovesObjectRecordAndCachedDetail() {
        long id = uploaded("a.txt", "x");
        assertThat(admin.get("/resource/oss/download/" + id).text()).isEqualTo("x");
        ok(admin.delete("/resource/oss/" + id));
        assertThat(storage.objects).isEmpty();
        assertThat(count("select count(*) from sys_oss")).isZero();
        rejected(admin.get("/resource/oss/download/" + id), "文件数据不存在");
        assertThat(admin.delete("/resource/oss/999").code()).isEqualTo(500);
    }

    @Test
    void deleteKeepsTheRecordWhenStorageRefuses() {
        long id = uploaded("a.txt", "x");
        storage.failing = true;
        rejected(admin.delete("/resource/oss/" + id), "删除文件失败");
        assertThat(count("select count(*) from sys_oss where oss_id = ?", id)).isEqualTo(1);
    }

    private final Map<String, Object> draft = Map.of("configKey", "backup", "accessKey", "ak", "secretKey", "sk", "bucketName", "second", "endpoint", "127.0.0.1:9000", "accessPolicy", "1", "isHttps", "N");

    @Test
    void switchingTheDefaultSendsNewUploadsToThatBucketWhileOldFilesStayReadable() {
        long old = uploaded("old.txt", "old");
        ok(admin.post("/resource/oss/config", with(draft, "endpoint", storage.endpoint())));
        Long id = value("select oss_config_id from sys_oss_config where config_key = 'backup'", Long.class);
        ok(admin.put("/resource/oss/config/changeStatus", Map.of("ossConfigId", id, "status", "0")));
        assertThat(jdbc.queryForList("select config_key from sys_oss_config where status = '0'", String.class)).containsExactly("backup");
        long fresh = uploaded("new.txt", "new");
        assertThat(value("select url from sys_oss where oss_id = ?", String.class, fresh)).contains("/second/");
        assertThat(admin.get("/resource/oss/download/" + old).text()).isEqualTo("old");
    }

    /** 存储配置的自定义域名、协议和区域决定文件的访问地址；配置删除后不能再用缓存中的旧密钥读取文件。 */
    @Test
    void addressesFollowTheConfigUntilItIsDeleted() {
        ok(admin.post("/resource/oss/config", with(draft, "endpoint", storage.endpoint(), "domain", "files.example.com", "isHttps", "N", "region", "eu-west-1")));
        Long id = value("select oss_config_id from sys_oss_config where config_key = 'backup'", Long.class);
        ok(admin.put("/resource/oss/config/changeStatus", Map.of("ossConfigId", id, "status", "0")));
        long file = uploaded("a.txt", "x");
        assertThat(value("select url from sys_oss where oss_id = ?", String.class, file)).startsWith("http://files.example.com/second/");
        ok(admin.put("/resource/oss/config", with(draft, "ossConfigId", id, "endpoint", storage.endpoint(), "domain", "files.example.com", "isHttps", "Y", "region", "eu-west-1", "accessPolicy", "0")));
        String signed = admin.get("/resource/oss/listByIds/" + file).data().path(0).path("url").asString();
        assertThat(signed).startsWith("https://files.example.com/").contains("eu-west-1");
        ok(admin.put("/resource/oss/config/changeStatus", Map.of("ossConfigId", 1, "status", "0")));
        ok(admin.delete("/resource/oss/config/" + id));
        rejected(admin.get("/resource/oss/listByIds/" + file), "获取OSS访问地址失败");
    }

    @Test
    void creatingOrEditingAConfigNeverProducesASecondDefault() {
        ok(admin.post("/resource/oss/config", with(draft, "status", "0")));
        Long id = value("select oss_config_id from sys_oss_config where config_key = 'backup'", Long.class);
        ok(admin.put("/resource/oss/config", with(draft, "ossConfigId", id, "status", "0", "bucketName", "third")));
        assertThat(value("select bucket_name from sys_oss_config where oss_config_id = ?", String.class, id)).isEqualTo("third");
        assertThat(jdbc.queryForList("select config_key from sys_oss_config where status = '0'", String.class)).containsExactly("minio");
    }

    @Test
    void editingTheDefaultConfigAppliesToTheNextUpload() {
        ok(admin.put("/resource/oss/config", with(draft, "ossConfigId", 1, "configKey", "minio", "endpoint", storage.endpoint(), "bucketName", "moved", "prefix", "docs")));
        long id = uploaded("a.txt", "x");
        assertThat(row("select service, url from sys_oss where oss_id = ?", id)).containsEntry("service", "minio")
            .hasEntrySatisfying("url", url -> assertThat((String) url).contains("/moved/docs/"));
    }

    /** 文件只记录配置 key：改名会让历史文件再也找不到存储位置。 */
    @Test
    void configKeysCannotBeChangedOnceCreated() {
        long file = uploaded("a.txt", "x");
        for (String key : List.of("renamed", "MINIO", "qiniu")) {
            rejected(admin.put("/resource/oss/config", with(draft, "ossConfigId", 1, "configKey", key, "bucketName", "moved")), "配置key创建后不可修改");
        }
        assertThat(row("select config_key, bucket_name from sys_oss_config where oss_config_id = 1")).containsEntry("config_key", "minio")
            .hasEntrySatisfying("bucket_name", bucket -> assertThat(bucket).isNotEqualTo("moved"));
        ok(admin.get("/resource/oss/listByIds/" + file));
    }

    @Test
    void clearingOptionalConfigFieldsIsPersisted() {
        jdbc.update("update sys_oss_config set prefix = 'p', region = 'r', ext1 = 'e', remark = 'm' where oss_config_id = 2");
        ok(admin.put("/resource/oss/config", with(draft, "ossConfigId", 2, "configKey", "qiniu")));
        assertThat(row("select prefix, region, ext1, remark from sys_oss_config where oss_config_id = 2")).allSatisfy((column, text) -> assertThat(text).isEqualTo(""));
    }

    @Test
    void configStatusRules() {
        rejected(admin.put("/resource/oss/config/changeStatus", Map.of("ossConfigId", 1, "status", "1")), "不能直接停用默认OSS配置");
        rejected(admin.put("/resource/oss/config/changeStatus", Map.of("ossConfigId", 999, "status", "0")), "OSS配置不存在");
        rejected(admin.put("/resource/oss/config/changeStatus", Map.of("status", "0")), "主键不能为空");
        rejected(admin.put("/resource/oss/config/changeStatus", Map.of("ossConfigId", 1)), "状态不能为空");
        assertThat(jdbc.queryForList("select config_key from sys_oss_config where status = '0'", String.class)).containsExactly("minio");
    }

    @Test
    void configValidation() {
        rejected(admin.post("/resource/oss/config", with(draft, "configKey", "minio")), "配置key已存在");
        rejected(admin.put("/resource/oss/config", with(draft, "ossConfigId", 999)), "OSS配置不存在");
        rejected(admin.post("/resource/oss/config", with(draft, "configKey", "a")), "长度必须介于2和20");
        rejected(admin.post("/resource/oss/config", with(draft, "configKey", "k".repeat(21))), "长度必须介于2和20");
        rejected(admin.post("/resource/oss/config", with(draft, "accessPolicy", "7")), "桶权限类型不合法");
        for (String field : List.of("configKey", "accessKey", "secretKey", "bucketName", "endpoint", "accessPolicy")) {
            rejected(admin.post("/resource/oss/config", with(draft, field, "")), "不能为空");
        }
    }

    @Test
    void builtInAndDefaultConfigsCannotBeDeleted() {
        rejected(admin.delete("/resource/oss/config/1"), "系统内置, 不可删除");
        rejected(admin.delete("/resource/oss/config/5,4"), "系统内置, 不可删除");
        jdbc.update("update sys_oss_config set status = case when oss_config_id = 5 then '0' else '1' end where oss_config_id > 0");
        rejected(admin.delete("/resource/oss/config/5"), "默认OSS配置不可删除");
        jdbc.update("update sys_oss_config set status = '1' where oss_config_id = 5");
        ok(admin.delete("/resource/oss/config/5"));
        assertThat(count("select count(*) from sys_oss_config")).isEqualTo(4);
        assertThat(admin.delete("/resource/oss/config/999").code()).isEqualTo(500);
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
        "                  | minio,qiniu,aliyun,qcloud,image",
        "?configKey=image  | image",
        "?bucketName=inf   | minio,qiniu,aliyun,qcloud,image",
        "?bucketName=zzz   | ''",
        "?status=0         | minio"
    })
    void configListFilters(String query, String expected) {
        assertThat(texts(admin.get("/resource/oss/config/list" + (query == null ? "" : query)).rows(), "configKey"))
            .containsExactly(expected.isEmpty() ? new String[0] : expected.split(","));
        assertThat(admin.get("/resource/oss/config/5").data().path("prefix").asString()).isEqualTo("image");
    }
}
