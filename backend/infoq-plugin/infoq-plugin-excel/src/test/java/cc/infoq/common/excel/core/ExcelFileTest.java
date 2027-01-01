package cc.infoq.common.excel.core;

import cc.infoq.common.excel.annotation.CellMerge;
import cc.infoq.common.excel.annotation.ExcelDictFormat;
import cc.infoq.common.excel.annotation.ExcelEnumFormat;
import cc.infoq.common.excel.annotation.ExcelNotation;
import cc.infoq.common.excel.annotation.ExcelRequired;
import cc.infoq.common.excel.convert.ExcelBigNumberConvert;
import cc.infoq.common.excel.convert.ExcelEnumConvert;
import cc.infoq.common.excel.utils.ExcelUtil;
import cc.infoq.common.service.DictService;
import cc.infoq.common.utils.SpringUtils;
import cn.idev.excel.annotation.ExcelIgnore;
import cn.idev.excel.annotation.ExcelIgnoreUnannotated;
import cn.idev.excel.annotation.ExcelProperty;
import cn.idev.excel.exception.ExcelAnalysisException;
import org.apache.poi.ss.usermodel.DataValidation;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.ss.usermodel.WorkbookFactory;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.context.support.GenericApplicationContext;
import tools.jackson.databind.ObjectMapper;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;
import java.util.stream.IntStream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** 用真实的 Excel 文件验证导出、导入：内容不丢失、合并准确、下拉可用。 */
@Tag("dev")
class ExcelFileTest {

    public enum Level {
        LOW("1", "低"), HIGH("2", "高"), NUMERIC("3", "100");
        private final String code;
        private final String text;

        Level(String code, String text) {
            this.code = code;
            this.text = text;
        }

        public String getCode() {
            return code;
        }

        public String getText() {
            return text;
        }
    }

    @ExcelIgnoreUnannotated
    public static class Member {
        private static final long serialVersionUID = 1L;
        private String hidden = "secret";
        @ExcelRequired
        @ExcelNotation("必须是已有部门")
        @ExcelProperty("部门")
        @CellMerge
        private String dept;
        @ExcelProperty("小组")
        @CellMerge(mergeBy = "dept")
        private String team;
        @ExcelProperty("编号")
        private Long number;
        @ExcelProperty(value = "级别", converter = ExcelEnumConvert.class)
        @ExcelEnumFormat(enumClass = Level.class)
        private String level;

        public Member() {
        }

        Member(String dept, String team) {
            this.dept = dept;
            this.team = team;
        }

        public String getHidden() {
            return hidden;
        }

        public void setHidden(String hidden) {
            this.hidden = hidden;
        }

        public String getDept() {
            return dept;
        }

        public void setDept(String dept) {
            this.dept = dept;
        }

        public String getTeam() {
            return team;
        }

        public void setTeam(String team) {
            this.team = team;
        }

        public Long getNumber() {
            return number;
        }

        public void setNumber(Long number) {
            this.number = number;
        }

        public String getLevel() {
            return level;
        }

        public void setLevel(String level) {
            this.level = level;
        }
    }

    /** 第二列被忽略、指定列号、没有表头注解的合并列。 */
    public static class Loose {
        private static final long serialVersionUID = 1L;
        @ExcelIgnore
        private String ignored;
        @CellMerge
        private String plain = "x";
        @ExcelProperty({"大类", "小类"})
        @CellMerge(index = 5)
        private String fixed = "y";

        public String getIgnored() {
            return ignored;
        }

        public String getPlain() {
            return plain;
        }

        public String getFixed() {
            return fixed;
        }
    }

    public static class Identified {
        @ExcelProperty(value = "编号", converter = ExcelBigNumberConvert.class)
        private Long number;
        @ExcelProperty("数量")
        private Integer amount;

        public Long getNumber() {
            return number;
        }

        public void setNumber(Long number) {
            this.number = number;
        }

        public Integer getAmount() {
            return amount;
        }

        public void setAmount(Integer amount) {
            this.amount = amount;
        }
    }

    public static class Choices {
        @ExcelProperty("状态")
        @ExcelDictFormat(readConverterExp = "1=启用,0=停用")
        private String status;
        @ExcelProperty("说明")
        @ExcelDictFormat
        private String remark;
    }

    @BeforeAll
    static void services() {
        GenericApplicationContext context = new GenericApplicationContext();
        context.registerBean(ObjectMapper.class, () -> new ObjectMapper());
        context.registerBean(DictService.class, () -> Mockito.mock(DictService.class));
        context.refresh();
        new SpringUtils().setApplicationContext(context);
    }

    private static void file(Consumer<ByteArrayOutputStream> export, ThrowingConsumer check) throws Exception {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        export.accept(output);
        try (Workbook workbook = WorkbookFactory.create(new ByteArrayInputStream(output.toByteArray()))) {
            check.accept(workbook);
        }
    }

    private interface ThrowingConsumer {
        void accept(Workbook workbook) throws Exception;
    }

    /** 每个字符是一行的部门，空格表示空值；返回合并后的区域和该列实际内容。 */
    private static String merged(String departments) throws Exception {
        List<Member> rows = new ArrayList<>();
        for (char dept : departments.toCharArray()) {
            rows.add(new Member(dept == ' ' ? null : String.valueOf(dept), null));
        }
        StringBuilder result = new StringBuilder();
        file(output -> ExcelUtil.exportExcel(rows, "s", Member.class, true, output, null), workbook -> {
            Sheet sheet = workbook.getSheetAt(0);
            for (Row row : sheet) {
                if (row.getRowNum() > 0) {
                    String value = row.getCell(0) == null ? "" : row.getCell(0).getStringCellValue();
                    result.append(value.isEmpty() ? "." : value);
                }
            }
            sheet.getMergedRegions().stream().map(CellRangeAddress::formatAsString).sorted().forEach(range -> result.append(' ').append(range));
        });
        return result.toString();
    }

    @Test
    @DisplayName("merge: only neighbouring equal values are merged and nothing else disappears")
    void mergingNeverHidesOtherValues() throws Exception {
        assertEquals("A. A2:A3", merged("AA"));
        assertEquals("A.B A2:A3", merged("AAB"));
        assertEquals("AB. A3:A4", merged("ABB"));
        assertEquals("A..B A2:A4", merged("AAAB"));
        assertEquals("AB", merged("AB"));
        assertEquals("ABA", merged("ABA"));
        assertEquals("A", merged("A"));
        assertEquals("A.. A2:A3", merged("AA "));
        assertEquals("A.A", merged("A A"));
        assertEquals("..A. A4:A5", merged("  AA"));
        assertEquals("..", merged("  "));
    }

    @Test
    @DisplayName("merge: a dependent column should also stop where its parent changes")
    void dependentColumnsFollowTheirParent() throws Exception {
        List<Member> rows = List.of(new Member("A", "x"), new Member("A", "x"), new Member("B", "x"), new Member("B", "x"));
        file(output -> ExcelUtil.exportExcel(rows, "s", Member.class, true, output, null), workbook ->
            assertEquals(List.of("A2:A3", "A4:A5", "B2:B3", "B4:B5"),
                workbook.getSheetAt(0).getMergedRegions().stream().map(CellRangeAddress::formatAsString).sorted().toList()));
    }

    @Test
    @DisplayName("merge: ignored columns do not count, fixed indexes and multi-level titles are respected")
    void columnsAndTitles() {
        List<Loose> rows = List.of(new Loose(), new Loose());
        assertEquals(List.of("A3:A4", "F3:F4"), CellMergeHandler.of(true).handle(rows).stream().map(CellRangeAddress::formatAsString).sorted().toList());
        assertEquals(List.of("A1:A2", "F1:F2"), CellMergeHandler.of(false, 9).handle(rows).stream().map(CellRangeAddress::formatAsString).sorted().toList());
    }

    @Test
    @DisplayName("header: required columns are highlighted and explained")
    void headersCarryHints() throws Exception {
        file(output -> ExcelUtil.exportExcel(List.of(new Member("A", "x")), "s", Member.class, output), workbook -> {
            Row head = workbook.getSheetAt(0).getRow(0);
            assertEquals("必须是已有部门", head.getCell(0).getCellComment().getString().getString());
            assertNull(head.getCell(1).getCellComment());
            assertEquals(10, workbook.getFontAt(head.getCell(0).getCellStyle().getFontIndex()).getColor());
            assertTrue(workbook.getFontAt(head.getCell(1).getCellStyle().getFontIndex()).getBold());
            assertEquals(4, head.getLastCellNum());
        });
    }

    @Test
    @DisplayName("numbers: ids longer than 15 digits survive a round trip")
    void longNumbersKeepEveryDigit() throws Exception {
        List<Identified> rows = new ArrayList<>();
        for (Long number : new Long[]{1L, 999999999999999L, 1234567890123456789L, -5L, null}) {
            Identified row = new Identified();
            row.setNumber(number);
            row.setAmount(1);
            rows.add(row);
        }
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        ExcelUtil.exportExcel(rows, "s", Identified.class, output);
        try (Workbook workbook = WorkbookFactory.create(new ByteArrayInputStream(output.toByteArray()))) {
            assertEquals(999999999999999d, workbook.getSheetAt(0).getRow(2).getCell(0).getNumericCellValue());
            assertEquals("1234567890123456789", workbook.getSheetAt(0).getRow(3).getCell(0).getStringCellValue());
        }
        assertEquals(Arrays.asList(1L, 999999999999999L, 1234567890123456789L, -5L, null),
            ExcelUtil.importExcel(new ByteArrayInputStream(output.toByteArray()), Identified.class).stream().map(Identified::getNumber).toList());
    }

    @Test
    @DisplayName("enum: labels are written and read back whatever cell type the user chose")
    void enumLabelsRoundTrip() throws Exception {
        List<Member> rows = new ArrayList<>();
        for (String level : new String[]{"1", "2", null, "9"}) {
            Member row = new Member("A", "x");
            row.setLevel(level);
            rows.add(row);
        }
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        ExcelUtil.exportExcel(rows, "s", Member.class, output);
        ByteArrayOutputStream edited = new ByteArrayOutputStream();
        try (Workbook workbook = WorkbookFactory.create(new ByteArrayInputStream(output.toByteArray()))) {
            Sheet sheet = workbook.getSheetAt(0);
            assertEquals(List.of("低", "高", "", ""), IntStream.rangeClosed(1, 4).mapToObj(i -> sheet.getRow(i).getCell(3).getStringCellValue()).toList());
            sheet.getRow(3).getCell(3).setCellValue(100);
            workbook.write(edited);
        }
        assertEquals(Arrays.asList("1", "2", "3", null),
            ExcelUtil.importExcel(new ByteArrayInputStream(edited.toByteArray()), Member.class).stream().map(Member::getLevel).toList());
    }

    @Test
    @DisplayName("enum: text outside the options is reported instead of being read as empty")
    void unknownEnumLabelsAreReported() throws Exception {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        ExcelUtil.exportExcel(List.of(new Member("A", "x"), new Member("B", "y")), "s", Member.class, output);
        ByteArrayOutputStream edited = new ByteArrayOutputStream();
        try (Workbook workbook = WorkbookFactory.create(new ByteArrayInputStream(output.toByteArray()))) {
            workbook.getSheetAt(0).getRow(2).getCell(3).setCellValue("最高");
            workbook.write(edited);
        }
        String message = assertThrows(ExcelAnalysisException.class,
            () -> ExcelUtil.importExcel(new ByteArrayInputStream(edited.toByteArray()), Member.class, false)).getMessage();
        assertTrue(message.contains("第3行-第4列"), message);
    }

    @Test
    @DisplayName("import: a wrong cell should be located by row, column and title")
    void importErrorsNameTheCell() throws Exception {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        try (Workbook workbook = new XSSFWorkbook()) {
            Sheet sheet = workbook.createSheet("s");
            Row head = sheet.createRow(0);
            head.createCell(0).setCellValue("编号");
            head.createCell(1).setCellValue("数量");
            Row row = sheet.createRow(1);
            row.createCell(0).setCellValue("1");
            row.createCell(1).setCellValue("很多");
            workbook.write(output);
        }
        String message = assertThrows(ExcelAnalysisException.class,
            () -> ExcelUtil.importExcel(new ByteArrayInputStream(output.toByteArray()), Identified.class, false)).getMessage();
        assertTrue(message.contains("第2行-第2列-表头数量"), message);
    }

    @Test
    @DisplayName("dropdown: fixed options are offered once per column, blank definitions are ignored")
    void fixedDropDowns() throws Exception {
        file(output -> ExcelUtil.exportExcel(List.of(), "s", Choices.class, output, List.of(new DropDownOptions(1, List.of()), new DropDownOptions(2, List.of("a", "b")))), workbook -> {
            List<? extends DataValidation> validations = workbook.getSheetAt(0).getDataValidations();
            assertEquals(List.of("启用,停用", "a,b"), validations.stream().map(item -> item.getValidationConstraint().getFormula1().replace("\"", "")).toList());
            assertEquals(1, validations.getFirst().getRegions().getCellRangeAddresses()[0].getFirstRow());
        });
    }

    @Test
    @DisplayName("dropdown: linked options offer exactly the children and leave the caller's data alone")
    void linkedDropDowns() throws Exception {
        DropDownOptions linked = new DropDownOptions();
        linked.setIndex(0);
        linked.setNextIndex(1);
        linked.setOptions(List.of("华东", "华北", "西北"));
        linked.setNextOptions(Map.of("华东", List.of("上海", "杭州"), "华北", List.of("北京")));
        file(output -> ExcelUtil.exportExcel(List.of(), "s", Choices.class, output, List.of(linked)), workbook -> {
            assertEquals("linkedOptions_0!$A$1:$C$1", workbook.getName("linkedOptions_0").getRefersToFormula());
            assertEquals("linkedOptions_0!$A$2:$A$3", workbook.getName("华东").getRefersToFormula());
            assertEquals("linkedOptions_0!$B$2:$B$2", workbook.getName("华北").getRefersToFormula());
            assertEquals("linkedOptions_0!$C$2:$C$2", workbook.getName("西北").getRefersToFormula());
            Sheet options = workbook.getSheet("linkedOptions_0");
            assertEquals("杭州", options.getRow(2).getCell(0).getStringCellValue());
            assertEquals("北京", options.getRow(1).getCell(1).getStringCellValue());
            assertNull(options.getRow(1).getCell(2));
            assertTrue(workbook.isSheetHidden(workbook.getSheetIndex(options)));
            List<String> children = workbook.getSheetAt(0).getDataValidations().stream()
                .filter(item -> item.getRegions().getCellRangeAddresses()[0].getFirstColumn() == 1)
                .map(item -> item.getValidationConstraint().getFormula1() + "@" + item.getRegions().getCellRangeAddresses()[0].formatAsString()).toList();
            assertEquals(List.of("INDIRECT(A2)@B2:B1001"), children, "每一行的二级下拉都引用本行的一级选项，且与一级下拉覆盖相同的行");
        });
        assertEquals(List.of("上海", "杭州"), linked.getNextOptions().get("华东"));
    }
}
