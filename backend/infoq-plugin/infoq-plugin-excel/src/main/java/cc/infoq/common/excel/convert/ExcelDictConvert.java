package cc.infoq.common.excel.convert;

import cc.infoq.common.excel.annotation.ExcelDictFormat;
import cc.infoq.common.excel.utils.ExcelUtil;
import cc.infoq.common.service.DictService;
import cc.infoq.common.utils.SpringUtils;
import cc.infoq.common.utils.StringUtils;
import cn.hutool.core.annotation.AnnotationUtil;
import cn.hutool.core.convert.Convert;
import cn.hutool.core.util.ObjectUtil;
import cn.idev.excel.converters.Converter;
import cn.idev.excel.enums.CellDataTypeEnum;
import cn.idev.excel.metadata.GlobalConfiguration;
import cn.idev.excel.metadata.data.ReadCellData;
import cn.idev.excel.metadata.data.WriteCellData;
import cn.idev.excel.metadata.property.ExcelContentProperty;
import lombok.extern.slf4j.Slf4j;

import java.lang.reflect.Field;
import java.util.Arrays;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * 字典格式化转换处理
 *
 * @author Pontus
 */
@Slf4j
public class ExcelDictConvert implements Converter<Object> {

    @Override
    public Class<Object> supportJavaTypeKey() {
        return Object.class;
    }

    @Override
    public CellDataTypeEnum supportExcelTypeKey() {
        return null;
    }

    @Override
    public Object convertToJavaData(ReadCellData<?> cellData, ExcelContentProperty contentProperty, GlobalConfiguration globalConfiguration) {
        ExcelDictFormat anno = getAnnotation(contentProperty.getField());
        String label = ExcelCellText.read(cellData);
        // 多选时逐项转换，任何一项无法识别都必须报错，不能当作没有填写
        String value = StringUtils.isBlank(label) ? StringUtils.EMPTY
            : Arrays.stream(label.split(Pattern.quote(anno.separator()))).map(item -> toValue(item, anno)).collect(Collectors.joining(anno.separator()));
        return Convert.convert(contentProperty.getField().getType(), value);
    }

    private String toValue(String label, ExcelDictFormat anno) {
        String value = StringUtils.isBlank(anno.dictType())
            ? ExcelUtil.reverseByExp(label, anno.readConverterExp(), anno.separator())
            : SpringUtils.getBean(DictService.class).getDictValue(anno.dictType(), label, anno.separator());
        if (StringUtils.isBlank(value)) {
            throw ExcelCellText.unknownOption(label);
        }
        return value;
    }

    @Override
    public WriteCellData<String> convertToExcelData(Object object, ExcelContentProperty contentProperty, GlobalConfiguration globalConfiguration) {
        if (ObjectUtil.isNull(object)) {
            return new WriteCellData<>("");
        }
        ExcelDictFormat anno = getAnnotation(contentProperty.getField());
        String type = anno.dictType();
        String value = Convert.toStr(object);
        String label;
        if (StringUtils.isBlank(type)) {
            label = ExcelUtil.convertByExp(value, anno.readConverterExp(), anno.separator());
        } else {
            label = SpringUtils.getBean(DictService.class).getDictLabel(type, value, anno.separator());
        }
        return new WriteCellData<>(label);
    }

    private ExcelDictFormat getAnnotation(Field field) {
        return AnnotationUtil.getAnnotation(field, ExcelDictFormat.class);
    }
}
