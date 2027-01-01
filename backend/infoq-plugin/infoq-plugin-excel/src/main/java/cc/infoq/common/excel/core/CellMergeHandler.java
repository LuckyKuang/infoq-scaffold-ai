package cc.infoq.common.excel.core;

import cc.infoq.common.excel.annotation.CellMerge;
import cc.infoq.common.utils.reflect.ReflectUtils;
import cn.hutool.core.collection.CollUtil;
import cn.hutool.core.util.ReflectUtil;
import cn.idev.excel.annotation.ExcelIgnore;
import cn.idev.excel.annotation.ExcelIgnoreUnannotated;
import cn.idev.excel.annotation.ExcelProperty;
import org.apache.poi.ss.util.CellRangeAddress;

import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.util.*;

/**
 * 单元格合并处理器
 *
 * @author Pontus
 */
public class CellMergeHandler {

    private final boolean hasTitle;
    private int rowIndex;

    private CellMergeHandler(final boolean hasTitle) {
        this.hasTitle = hasTitle;
        // 行合并开始下标
        this.rowIndex = hasTitle ? 1 : 0;
    }

    private CellMergeHandler(final boolean hasTitle, final int rowIndex) {
        this.hasTitle = hasTitle;
        this.rowIndex = hasTitle ? rowIndex : 0;
    }

    public List<CellRangeAddress> handle(List<?> rows) {
        // 如果入参为空集合则返回空集
        if (CollUtil.isEmpty(rows)) {
            return Collections.emptyList();
        }

        // 获取有合并注解的字段
        Map<Field, FieldColumnIndex> mergeFields = getFieldColumnIndexMap(rows.get(0).getClass());
        // 如果没有需要合并的字段则返回空集
        if (CollUtil.isEmpty(mergeFields)) {
            return Collections.emptyList();
        }

        // 结果集
        List<CellRangeAddress> result = new ArrayList<>();

        for (Map.Entry<Field, FieldColumnIndex> item : mergeFields.entrySet()) {
            String fieldName = item.getKey().getName();
            int colNum = item.getValue().colIndex();
            CellMerge cellMerge = item.getValue().cellMerge();

            // 逐行比较，值发生变化或到达末尾时，合并此前连续相同的行
            int start = 0;
            for (int i = 1; i <= rows.size(); i++) {
                if (i < rows.size() && isMerge(rows.get(i), rows.get(i - 1), fieldName, cellMerge)) {
                    continue;
                }
                if (i - start > 1) {
                    result.add(new CellRangeAddress(start + rowIndex, i - 1 + rowIndex, colNum, colNum));
                }
                start = i;
            }
        }
        return result;
    }

    /**
     * 获取带有合并注解的字段列索引和合并注解信息Map集
     */
    private Map<Field, FieldColumnIndex> getFieldColumnIndexMap(Class<?> clazz) {
        boolean annotationPresent = clazz.isAnnotationPresent(ExcelIgnoreUnannotated.class);
        Field[] fields = ReflectUtils.getFields(clazz, field -> {
            if (Modifier.isStatic(field.getModifiers()) || field.isAnnotationPresent(ExcelIgnore.class)) {
                return false;
            }
            return !annotationPresent || field.isAnnotationPresent(ExcelProperty.class);
        });

        // 有注解的字段
        Map<Field, FieldColumnIndex> mergeFields = new LinkedHashMap<>();
        for (int i = 0; i < fields.length; i++) {
            Field field = fields[i];
            if (!field.isAnnotationPresent(CellMerge.class)) {
                continue;
            }
            CellMerge cm = field.getAnnotation(CellMerge.class);
            int index = cm.index() == -1 ? i : cm.index();
            mergeFields.put(field, FieldColumnIndex.of(index, cm));

            if (hasTitle) {
                ExcelProperty property = field.getAnnotation(ExcelProperty.class);
                rowIndex = Math.max(rowIndex, property == null ? 1 : property.value().length);
            }
        }
        return mergeFields;
    }

    /**
     * 当前行与上一行是否应合并：值非空且相同，并且依赖字段也全部相同
     */
    private boolean isMerge(Object currentRow, Object preRow, String fieldName, CellMerge cellMerge) {
        Object current = ReflectUtils.invokeGetter(currentRow, fieldName);
        if (current == null || "".equals(current) || !current.equals(ReflectUtils.invokeGetter(preRow, fieldName))) {
            return false;
        }
        for (String dependency : cellMerge.mergeBy()) {
            if (!Objects.equals(ReflectUtil.getFieldValue(preRow, dependency), ReflectUtil.getFieldValue(currentRow, dependency))) {
                return false;
            }
        }
        return true;
    }

    /**
     * 字段列索引和合并注解信息
     */
    record FieldColumnIndex(int colIndex, CellMerge cellMerge) {
        static FieldColumnIndex of(int colIndex, CellMerge cellMerge) {
            return new FieldColumnIndex(colIndex, cellMerge);
        }
    }

    /**
     * 创建一个单元格合并处理器实例
     *
     * @param hasTitle 是否合并标题
     * @param rowIndex 行索引
     * @return 单元格合并处理器
     */
    public static CellMergeHandler of(final boolean hasTitle, final int rowIndex) {
        return new CellMergeHandler(hasTitle, rowIndex);
    }

    /**
     * 创建一个单元格合并处理器实例
     *
     * @param hasTitle 是否合并标题
     * @return 单元格合并处理器
     */
    public static CellMergeHandler of(final boolean hasTitle) {
        return new CellMergeHandler(hasTitle);
    }

    /**
     * 创建一个单元格合并处理器实例（默认不合并标题）
     *
     * @return 单元格合并处理器
     */
    public static CellMergeHandler of() {
        return new CellMergeHandler(false);
    }

}
