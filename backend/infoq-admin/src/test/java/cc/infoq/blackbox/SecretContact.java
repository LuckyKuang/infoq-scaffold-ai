package cc.infoq.blackbox;

import cc.infoq.common.encrypt.annotation.EncryptField;
import cc.infoq.common.encrypt.enumd.AlgorithmType;
import cc.infoq.common.encrypt.enumd.EncodeType;

import java.util.List;

/** 字段加密测试用实体，必须是顶层类才会被插件扫描。 */
public class SecretContact {

    private Long id;
    private String name;
    @EncryptField
    private String phone;
    @EncryptField(algorithm = AlgorithmType.AES, encode = EncodeType.HEX, password = "0123456789abcdef")
    private String card;

    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public String getPhone() {
        return phone;
    }

    public void setPhone(String phone) {
        this.phone = phone;
    }

    public String getCard() {
        return card;
    }

    public void setCard(String card) {
        this.card = card;
    }

    private List<Object> values() {
        return java.util.Arrays.asList(id, name, phone, card);
    }

    @Override
    public boolean equals(Object other) {
        return other instanceof SecretContact contact && values().equals(contact.values());
    }

    @Override
    public int hashCode() {
        return values().hashCode();
    }

    @Override
    public String toString() {
        return values().toString();
    }
}
