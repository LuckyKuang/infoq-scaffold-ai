package cc.infoq.common.excel.convert;

import cn.idev.excel.metadata.data.ReadCellData;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/**
 * 读取下拉选项类单元格的文本
 *
 * @author Pontus
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class ExcelCellText {

    /**
     * 用户在 Excel 中重新填写后，纯数字的文本会变成数值单元格，因此不能只读取字符串值
     *
     * @return 单元格文本，空单元格返回 null
     */
    static String read(ReadCellData<?> cellData) {
        return switch (cellData.getType()) {
            case STRING, DIRECT_STRING, RICH_TEXT_STRING -> cellData.getStringValue();
            case NUMBER -> cellData.getNumberValue().stripTrailingZeros().toPlainString();
            case BOOLEAN -> String.valueOf(cellData.getBooleanValue());
            case EMPTY -> null;
            default -> throw new IllegalArgumentException("单元格类型异常!");
        };
    }

    static IllegalArgumentException unknownOption(String text) {
        return new IllegalArgumentException("无法识别的选项: " + text);
    }
}
