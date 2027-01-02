<template>
  <div class="p-2">
    <transition :enter-active-class="proxy?.animate.searchAnimate.enter" :leave-active-class="proxy?.animate.searchAnimate.leave">
      <div v-show="showSearch" class="mb-[10px]">
        <el-card shadow="hover">
          <el-form ref="queryFormRef" :model="queryParams" :inline="true">
            <el-form-item label="文件名" prop="fileName">
              <el-input v-model="queryParams.fileName" placeholder="请输入文件名" clearable @keyup.enter="handleQuery" />
            </el-form-item>
            <el-form-item label="原名" prop="originalName">
              <el-input v-model="queryParams.originalName" placeholder="请输入原名" clearable @keyup.enter="handleQuery" />
            </el-form-item>
            <el-form-item label="文件后缀" prop="fileSuffix">
              <el-input v-model="queryParams.fileSuffix" placeholder="请输入文件后缀" clearable @keyup.enter="handleQuery" />
            </el-form-item>
            <el-form-item label="创建时间" style="width: 308px">
              <el-date-picker
                v-model="dateRangeCreateTime"
                value-format="YYYY-MM-DD"
                type="daterange"
                range-separator="-"
                start-placeholder="开始日期"
                end-placeholder="结束日期"
              ></el-date-picker>
            </el-form-item>
            <el-form-item label="服务商" prop="service">
              <el-input v-model="queryParams.service" placeholder="请输入服务商" clearable @keyup.enter="handleQuery" />
            </el-form-item>
            <el-form-item>
              <el-button type="primary" icon="search" @click="handleQuery">搜索</el-button>
              <el-button icon="Refresh" @click="resetQuery">重置</el-button>
            </el-form-item>
          </el-form>
        </el-card>
      </div>
    </transition>

    <el-card shadow="hover">
      <template #header>
        <el-row :gutter="10" class="mb8">
          <el-col :span="1.5">
            <el-button v-hasPermi="['system:oss:upload']" type="primary" plain icon="Upload" @click="handleFile">上传文件</el-button>
          </el-col>
          <el-col :span="1.5">
            <el-button v-hasPermi="['system:oss:upload']" type="primary" plain icon="Upload" @click="handleImage">上传图片</el-button>
          </el-col>
          <el-col :span="1.5">
            <el-button v-hasPermi="['system:oss:remove']" type="danger" plain icon="Delete" :disabled="multiple" @click="handleDelete()">
              删除
            </el-button>
          </el-col>
          <el-col :span="1.5">
            <el-button v-hasPermi="['system:config:edit']" :type="previewListResource ? 'danger' : 'warning'" plain @click="handlePreviewListResource"
              >预览开关 : {{ previewListResource ? '禁用' : '启用' }}</el-button
            >
          </el-col>
          <el-col :span="1.5">
            <el-button v-hasPermi="['system:ossConfig:list']" type="info" plain icon="Operation" @click="handleOssConfig">配置管理</el-button>
          </el-col>
          <right-toolbar v-model:show-search="showSearch" @query-table="getList"></right-toolbar>
        </el-row>
      </template>

      <el-table
        v-if="showTable"
        v-loading="loading"
        :data="ossList"
        border
        :header-cell-class-name="handleHeaderClass"
        @selection-change="handleSelectionChange"
        @sort-change="handleSortChange"
      >
        <el-table-column type="selection" width="55" align="center" />
        <el-table-column label="文件名" align="center" prop="fileName" />
        <el-table-column label="原名" align="center" prop="originalName" />
        <el-table-column label="文件后缀" align="center" prop="fileSuffix" />
        <el-table-column label="文件展示" align="center" prop="url" min-width="130">
          <template #default="scope">
            <ImagePreview v-if="previewListResource && isImage(scope.row.fileSuffix)" :width="100" :height="100" :src="scope.row.url" />
            <span v-else v-text="scope.row.url" />
          </template>
        </el-table-column>
        <el-table-column label="创建时间" align="center" prop="createTime" width="180" sortable="custom" :sort-orders="sortOrders">
          <template #default="scope">
            <span>{{ proxy.parseTime(scope.row.createTime, '{y}-{m}-{d}') }}</span>
          </template>
        </el-table-column>
        <el-table-column label="上传人" align="center" prop="createByName" />
        <el-table-column label="服务商" align="center" prop="service" sortable="custom" :sort-orders="sortOrders" />
        <el-table-column label="操作" align="center" class-name="small-padding fixed-width">
          <template #default="scope">
            <el-tooltip content="下载" placement="top">
              <el-button
                v-hasPermi="['system:oss:download']"
                link
                type="primary"
                icon="Download"
                @click="handleDownload(scope.row as OssVO)"
              ></el-button>
            </el-tooltip>
            <el-tooltip content="删除" placement="top">
              <el-button v-hasPermi="['system:oss:remove']" link type="primary" icon="Delete" @click="handleDelete(scope.row as OssVO)"></el-button>
            </el-tooltip>
          </template>
        </el-table-column>
      </el-table>

      <pagination v-show="total > 0" v-model:page="queryParams.pageNum" v-model:limit="queryParams.pageSize" :total="total" @pagination="getList" />
    </el-card>
    <!-- 添加或修改OSS对象存储对话框 -->
    <el-dialog v-model="dialog.visible" :title="dialog.title" width="500px" append-to-body>
      <el-form label-width="80px">
        <el-form-item label="文件名">
          <div class="oss-pending-upload">
            <el-upload
              v-model:file-list="pendingUploadFiles"
              name="file"
              :auto-upload="false"
              :accept="pendingUploadAccept"
              :limit="1"
              :list-type="type === 1 ? 'picture-card' : 'text'"
              :on-change="handlePendingUploadChange"
              :on-exceed="handlePendingUploadExceed"
            >
              <el-button v-if="type === 0 && pendingUploadFiles.length < 1" type="primary">选取文件</el-button>
              <div v-if="type === 1 && pendingUploadFiles.length < 1" class="oss-image-upload-trigger" aria-label="选择图片">
                <span class="oss-image-upload-plus">+</span>
                <span>选择图片</span>
              </div>
            </el-upload>
            <div class="oss-pending-upload-tip">{{ pendingUploadTip }}</div>
          </div>
        </el-form-item>
      </el-form>
      <template #footer>
        <div class="dialog-footer">
          <el-button :loading="buttonLoading" type="primary" @click="submitForm">确 定</el-button>
          <el-button @click="dialog.visible = false">取 消</el-button>
        </div>
      </template>
    </el-dialog>
  </div>
</template>

<script setup name="Oss" lang="ts">
import { delOss, listOss, uploadOss } from '@/api/system/oss';
import ImagePreview from '@/components/ImagePreview/index.vue';
import { OssQuery, OssVO } from '@/api/system/oss/types';
import type { UploadFile, UploadRawFile, UploadUserFile } from 'element-plus/es/components/upload';

const router = useRouter();
const { proxy } = getCurrentInstance() as ComponentInternalInstance;

const ossList = ref<OssVO[]>([]);
const showTable = ref(true);
const buttonLoading = ref(false);
const loading = ref(true);
const showSearch = ref(true);
const ids = ref<Array<string | number>>([]);
const multiple = ref(true);
const total = ref(0);
const type = ref(0);
const previewListResource = ref(true);
const dateRangeCreateTime = ref<[string, string]>(['', '']);
const pendingUploadFiles = ref<UploadUserFile[]>([]);

const fileUploadTypes = ['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'pdf'];
const imageUploadTypes = ['png', 'jpg', 'jpeg'];
const maxUploadSizeMb = 5;

const dialog = reactive<DialogOption>({
  visible: false,
  title: ''
});

// 默认排序
const defaultSort = ref({ prop: 'createTime', order: 'ascending' });
// 依次点击表头时的排序方向
const sortOrders: ('ascending' | 'descending' | null)[] = ['descending', 'ascending', null];

const queryFormRef = ref<ElFormInstance>();

const queryParams = ref<OssQuery>({
  pageNum: 1,
  pageSize: 10,
  fileName: '',
  originalName: '',
  fileSuffix: '',
  createTime: '',
  service: '',
  orderByColumn: defaultSort.value.prop,
  isAsc: defaultSort.value.order
});

const pendingUploadTypes = computed(() => (type.value === 1 ? imageUploadTypes : fileUploadTypes));
const pendingUploadAccept = computed(() => pendingUploadTypes.value.map((item) => `.${item}`).join(','));
const pendingUploadTip = computed(() =>
  type.value === 1
    ? `请上传大小不超过 ${maxUploadSizeMb}MB，格式为 ${imageUploadTypes.join('/')} 的图片`
    : `请上传大小不超过 ${maxUploadSizeMb}MB，格式为 ${fileUploadTypes.join('/')} 的文件`
);

const getFileExtension = (fileName: string) => (fileName.includes('.') ? fileName.slice(fileName.lastIndexOf('.') + 1).toLowerCase() : '');

const validatePendingUploadFile = (file: UploadRawFile) => {
  const allowedTypes = pendingUploadTypes.value;
  const isAllowed = allowedTypes.includes(getFileExtension(file.name)) || (type.value === 1 && ['image/png', 'image/jpeg'].includes(file.type));
  if (!isAllowed) {
    proxy?.$modal.msgError(
      type.value === 1 ? `文件格式不正确，请上传 ${allowedTypes.join('/')} 图片格式文件` : `文件格式不正确，请上传 ${allowedTypes.join('/')} 格式文件`
    );
    return false;
  }
  if (file.name.includes(',')) {
    proxy?.$modal.msgError('文件名不能包含英文逗号');
    return false;
  }
  if (file.size / 1024 / 1024 > maxUploadSizeMb) {
    proxy?.$modal.msgError(type.value === 1 ? `上传图片大小不能超过 ${maxUploadSizeMb}MB` : `上传文件大小不能超过 ${maxUploadSizeMb}MB`);
    return false;
  }
  return true;
};

const handlePendingUploadChange = (uploadFile: UploadFile) => {
  pendingUploadFiles.value = validatePendingUploadFile(uploadFile.raw!) ? [{ ...uploadFile, status: 'success' }] : [];
};

const handlePendingUploadExceed = () => {
  proxy?.$modal.msgWarning('最多上传 1 个文件');
};

/** 查询OSS对象存储列表 */
const getList = async () => {
  loading.value = true;
  try {
    const config = await proxy!.getConfigKey('sys.oss.previewListResource');
    previewListResource.value = config.data === 'true';
    const response = await listOss(proxy?.addDateRange(queryParams.value, dateRangeCreateTime.value, 'CreateTime'));
    ossList.value = response.rows;
    total.value = response.total;
  } finally {
    loading.value = false;
    showTable.value = true;
  }
};
/** 是否为可以预览的图片 */
const isImage = (fileSuffix: string) => ['.png', '.jpg', '.jpeg'].includes(fileSuffix.toLowerCase());
/** 搜索按钮操作 */
function handleQuery() {
  queryParams.value.pageNum = 1;
  getList();
}
/** 重置按钮操作 */
function resetQuery() {
  showTable.value = false;
  dateRangeCreateTime.value = ['', ''];
  queryFormRef.value?.resetFields();
  queryParams.value.orderByColumn = defaultSort.value.prop;
  queryParams.value.isAsc = defaultSort.value.order;
  handleQuery();
}
/** 选择条数  */
function handleSelectionChange(selection: OssVO[]) {
  ids.value = selection.map((item) => item.ossId);
  multiple.value = !selection.length;
}
interface SortableColumn {
  order?: string | null;
  multiOrder?: string | null;
  property: string;
}

/** 表格只保留最后一列的排序方向，渲染表头时恢复其他列的方向，以支持多列同时排序 */
const handleHeaderClass = ({ column }: { column: SortableColumn }) => {
  column.order = column.multiOrder;
  return '';
};
/** 点击表头或排序箭头 */
const handleSortChange = ({ column, order }: { column: SortableColumn; order: string | null }) => {
  column.multiOrder = order;
  handleOrderChange(column.property, order);
};
const handleOrderChange = (prop: string, order: string | null) => {
  const orderByArr = queryParams.value.orderByColumn ? queryParams.value.orderByColumn.split(',') : [];
  const isAscArr = queryParams.value.isAsc ? queryParams.value.isAsc.split(',') : [];
  const propIndex = orderByArr.indexOf(prop);
  if (propIndex !== -1) {
    if (order) {
      //排序里已存在 只修改排序
      isAscArr[propIndex] = order;
    } else {
      //如果order为null 则删除排序字段和属性
      isAscArr.splice(propIndex, 1); //删除排序
      orderByArr.splice(propIndex, 1); //删除属性
    }
  } else if (order) {
    //排序里不存在则新增排序
    orderByArr.push(prop);
    isAscArr.push(order);
  }
  //合并排序
  queryParams.value.orderByColumn = orderByArr.join(',');
  queryParams.value.isAsc = isAscArr.join(',');
  getList();
};
/** 打开存储配置 */
const handleOssConfig = () => {
  router.push('/system/oss-config/index');
};
/** 打开上传对话框，每次都从空白开始 */
const openUpload = (uploadType: number, title: string) => {
  pendingUploadFiles.value = [];
  type.value = uploadType;
  dialog.title = title;
  dialog.visible = true;
};
/** 文件按钮操作 */
const handleFile = () => openUpload(0, '上传文件');
/** 图片按钮操作 */
const handleImage = () => openUpload(1, '上传图片');
/** 提交按钮 */
const submitForm = async () => {
  const file = (pendingUploadFiles.value[0] as UploadFile | undefined)?.raw;
  if (!file) {
    proxy?.$modal.msgWarning('请选择要上传的文件');
    return;
  }
  buttonLoading.value = true;
  proxy?.$modal.loading(type.value === 1 ? '正在上传图片，请稍候...' : '正在上传文件，请稍候...');
  try {
    await uploadOss(file, 'file');
  } finally {
    proxy?.$modal.closeLoading();
    buttonLoading.value = false;
  }
  proxy?.$modal.msgSuccess('上传成功');
  dialog.visible = false;
  await getList();
};
/** 下载按钮操作 */
const handleDownload = (row: OssVO) => {
  proxy?.$download.oss(row.ossId);
};
/** 预览开关按钮  */
const handlePreviewListResource = async () => {
  const preview = !previewListResource.value;
  const text = preview ? '启用' : '停用';
  try {
    await proxy?.$modal.confirm('确认要"' + text + '""预览列表图片"配置吗?');
    await proxy?.updateConfigByKey('sys.oss.previewListResource', preview);
    await getList();
    proxy?.$modal.msgSuccess(text + '成功');
  } catch {
    return;
  }
};
/** 删除按钮操作 */
const handleDelete = async (row?: OssVO) => {
  const ossIds = row?.ossId || ids.value;
  await proxy?.$modal.confirm('是否确认删除OSS对象存储编号为"' + ossIds + '"的数据项?');
  await delOss(ossIds);
  await getList();
  proxy?.$modal.msgSuccess('删除成功');
};

onMounted(() => {
  getList();
});
</script>

<style scoped lang="scss">
.oss-pending-upload {
  width: 100%;
}

.oss-image-upload-trigger {
  align-items: center;
  color: var(--el-text-color-secondary);
  display: flex;
  flex-direction: column;
  font-size: 13px;
  gap: 6px;
  height: 100%;
  justify-content: center;
  width: 100%;
}

.oss-image-upload-plus {
  font-size: 24px;
  line-height: 1;
}

.oss-pending-upload-tip {
  color: var(--el-text-color-secondary);
  font-size: 13px;
  line-height: 1.5;
  margin-top: 6px;
}
</style>
