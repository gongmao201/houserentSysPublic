<template>
  <div class="v2-page">
    <el-form :inline="true" size="small">
      <el-form-item label="状态">
        <el-select v-model="status" clearable placeholder="全部" style="width: 170px" @change="refresh">
          <el-option v-for="s in statuses" :label="s.label" :value="s.value" :key="s.value"></el-option>
        </el-select>
      </el-form-item>
      <el-button type="primary" size="small" :loading="loading" @click="refresh">刷新列表</el-button>
      <el-button size="small" v-if="canCreate()" @click="openCreate">新建报修</el-button>
    </el-form>

    <el-table :data="list" border size="small" style="width: 100%">
      <el-table-column prop="id" label="工单号" width="180" show-overflow-tooltip></el-table-column>
      <el-table-column prop="houseId" label="房源 ID" width="180" show-overflow-tooltip></el-table-column>
      <el-table-column label="类型" width="110">
        <template slot-scope="scope">{{ typeLabel(scope.row.type) }}</template>
      </el-table-column>
      <el-table-column prop="description" label="描述" show-overflow-tooltip></el-table-column>
      <el-table-column label="状态" width="120">
        <template slot-scope="scope"><el-tag :type="tagType(scope.row.status)">{{ statusLabel(scope.row.status) }}</el-tag></template>
      </el-table-column>
      <el-table-column prop="createTime" label="创建时间" width="170"></el-table-column>
      <el-table-column label="操作" width="260">
        <template slot-scope="scope">
          <el-button size="mini" :disabled="actingId === scope.row.id" @click="openDetail(scope.row.id)">详情</el-button>
          <el-button
            v-for="a in actionsOf(scope.row)"
            :key="a.action"
            size="mini"
            type="primary"
            :disabled="actingId === scope.row.id"
            @click="doAction(scope.row, a.action)"
          >{{ a.label }}</el-button>
        </template>
      </el-table-column>
    </el-table>

    <el-pagination style="margin-top: 12px" background layout="total, prev, pager, next"
                   :total="page.count" :page-size="page.pageSize" :current-page="page.pageNo"
                   @current-change="onPageChange"></el-pagination>
    <el-empty v-if="!loading && list.length === 0" description="暂无报修工单"></el-empty>

    <el-dialog title="工单详情与时间线" :visible.sync="detailVisible" width="640px">
      <div v-if="detail">
        <el-descriptions :column="2" border size="small">
          <el-descriptions-item label="状态">{{ statusLabel(detail.status) }}</el-descriptions-item>
          <el-descriptions-item label="类型">{{ typeLabel(detail.type) }}</el-descriptions-item>
          <el-descriptions-item label="房源">{{ detail.houseId }}</el-descriptions-item>
          <el-descriptions-item label="租约">{{ detail.leaseId || '—' }}</el-descriptions-item>
          <el-descriptions-item label="租客">{{ detail.tenantId }}</el-descriptions-item>
          <el-descriptions-item label="房东">{{ detail.landlordId }}</el-descriptions-item>
          <el-descriptions-item label="期望上门">{{ detail.expectTime || '—' }}</el-descriptions-item>
          <el-descriptions-item label="验收评分">{{ detail.tenantScore || '—' }}</el-descriptions-item>
          <el-descriptions-item label="问题描述" :span="2">{{ detail.description }}</el-descriptions-item>
          <el-descriptions-item label="取消原因" :span="2" v-if="detail.cancelReason">{{ detail.cancelReason }}</el-descriptions-item>
        </el-descriptions>
        <div class="sub-title">处理时间线</div>
        <el-timeline>
          <el-timeline-item v-for="(log, i) in detail.logs" :key="i" :timestamp="log.createdAt || ''">
            {{ log.fromStatus ? statusLabel(log.fromStatus) : '提交' }} →
            {{ statusLabel(log.toStatus) }}（{{ log.operatorRole || '—' }}）{{ log.remark }}
          </el-timeline-item>
        </el-timeline>
        <div v-if="detail.images && detail.images.length">
          <div class="sub-title">现场图片</div>
          <el-image
            v-for="(img, i) in detail.images"
            :key="i"
            :src="imgUrl(img.url)"
            :preview-src-list="detailImages"
            class="thumb"
            fit="cover"
          ></el-image>
        </div>
      </div>
      <div slot="footer">
        <el-button size="small" @click="detailVisible = false">关闭</el-button>
      </div>
    </el-dialog>

    <el-dialog title="新建报修" :visible.sync="createVisible" width="540px" :close-on-click-modal="false">
      <el-alert
        type="info"
        :closable="false"
        show-icon
        title="后端红线：只有该房源「当前生效租约」的租客可提交（管理员可补录）"
        style="margin-bottom: 12px"
      ></el-alert>
      <el-form :model="form" label-width="100px" size="small">
        <el-form-item label="房源 ID" required><el-input v-model="form.houseId"></el-input></el-form-item>
        <el-form-item label="租约 ID"><el-input v-model="form.leaseId" placeholder="可留空，有租约时建议填写"></el-input></el-form-item>
        <el-form-item label="类型">
          <el-select v-model="form.type">
            <el-option v-for="t in types" :label="t.label" :value="t.value" :key="t.value"></el-option>
          </el-select>
        </el-form-item>
        <el-form-item label="问题描述" required>
          <el-input type="textarea" :rows="3" v-model="form.description" :maxlength="1000" show-word-limit></el-input>
        </el-form-item>
        <el-form-item label="现场图片">
          <el-upload
            action="#"
            list-type="picture-card"
            :show-file-list="false"
            :http-request="uploadImage"
            :before-upload="beforeImage"
            :disabled="form.images.length >= 3"
          >
            <i class="el-icon-plus"></i>
          </el-upload>
          <div class="upload-tip">最多 3 张，单张 ≤5MB，支持 jpg/png/webp</div>
          <div class="thumb-list">
            <div class="thumb-box" v-for="(url, i) in form.images" :key="url">
              <el-image :src="imgUrl(url)" class="thumb" fit="cover"></el-image>
              <i class="el-icon-close remove" @click="removeImage(i)"></i>
            </div>
          </div>
        </el-form-item>
      </el-form>
      <div slot="footer">
        <el-button @click="createVisible = false">取消</el-button>
        <el-button type="primary" :loading="creating" @click="createRepair">提交</el-button>
      </div>
    </el-dialog>
  </div>
</template>

<script>
import { v2 } from '../../network/v2';
import { onErr, enumLabel, fetchList } from './common';
import { base } from '../../config';

export default {
  name: 'RepairManage',
  data() {
    return {
      loading: false,
      creating: false,
      actingId: '',
      status: '',
      list: [],
      page: { pageNo: 1, pageSize: 10, count: 0 },
      statuses: [
        { value: 'CREATED', label: '待接单' }, { value: 'ACCEPTED', label: '已接单' },
        { value: 'ON_SITE', label: '上门中' }, { value: 'COMPLETED', label: '已完成' },
        { value: 'ACCEPTED_BY_TENANT', label: '已验收' }, { value: 'CANCELLED', label: '已取消' }
      ],
      types: [
        { value: 'WATER', label: '水暖' }, { value: 'ELECTRIC', label: '电路' },
        { value: 'DOOR_WINDOW', label: '门窗' }, { value: 'APPLIANCE', label: '家电' }, { value: 'OTHER', label: '其他' }
      ],
      /**状态 → 可选动作；具体某人能否执行由 canAct 再按角色/归属过滤 */
      actions: {
        CREATED: [{ action: 'accept', label: '接单' }, { action: 'cancel', label: '取消' }],
        ACCEPTED: [{ action: 'arrive', label: '上门' }, { action: 'cancel', label: '取消' }],
        ON_SITE: [{ action: 'complete', label: '完成' }, { action: 'cancel', label: '取消' }],
        COMPLETED: [{ action: 'confirm', label: '验收' }, { action: 'cancel', label: '取消' }]
      },
      detailVisible: false,
      detail: null,
      createVisible: false,
      form: { houseId: '', leaseId: '', type: 'WATER', description: '', images: [] }
    };
  },
  computed: {
    detailImages() {
      const self = this;
      return ((this.detail && this.detail.images) || []).map(function (img) { return self.imgUrl(img.url); });
    }
  },
  mounted() { this.loadList(); },
  methods: {
    /**当前登录用户：优先 Vuex（可响应 Header 的异步写入），再回落 localStorage */
    currentUser() {
      const storeUser = (this.$store && this.$store.state.user) || {};
      if (storeUser && storeUser.id) {
        return storeUser;
      }
      try {
        return JSON.parse(localStorage.getItem('loginData') || '{}') || {};
      } catch (e) {
        return {};
      }
    },
    roleOf() {
      return Number(this.currentUser().role);
    },
    isAdminUser() {
      return this.roleOf() === 2;
    },
    /**只有租客（或管理员补录）需要“新建报修”；房东处理工单即可 */
    canCreate() {
      const role = this.roleOf();
      return this.isAdminUser() || role === 0;
    },
    //刷新/切换筛选入口：回到第 1 页，避免停在第 2+ 页时筛出空列表
    refresh() {
      this.page.pageNo = 1;
      this.loadList();
    },
    loadList() {
      const params = { pageNo: this.page.pageNo, pageSize: this.page.pageSize };
      if (this.status) { params.status = this.status; }
      fetchList(this, v2.myRepairs, params);
    },
    onPageChange(p) { this.page.pageNo = p; this.loadList(); },
    openDetail(id) {
      v2.repairDetail(id).then(function (res) {
        this.detail = res;
        this.detailVisible = true;
      }.bind(this)).catch(this.onError);
    },
    openCreate() {
      this.form = { houseId: '', leaseId: '', type: 'WATER', description: '', images: [] };
      this.createVisible = true;
    },
    beforeImage(file) {
      if (!/^image\/(jpeg|jpg|png|webp)$/i.test(file.type)) {
        this.$message.error('只允许 jpg/png/webp 图片');
        return false;
      }
      if (file.size > 5 * 1024 * 1024) {
        this.$message.error('单张图片不能超过 5MB');
        return false;
      }
      if (this.form.images.length >= 3) {
        this.$message.error('最多上传 3 张图片');
        return false;
      }
      return true;
    },
    uploadImage(options) {
      const file = options.file;
      v2.upload(file).then(function (res) {
        // 后端返回 {url, thumbUrl, ...}，报修只存 url
        this.form.images.push(res.url);
        if (options.onSuccess) { options.onSuccess(res); }
      }.bind(this)).catch(function (err) {
        this.$message.error('图片上传失败：' + ((err && err.message) || '未知错误'));
        if (options.onError) { options.onError(err); }
      }.bind(this));
    },
    removeImage(index) {
      this.form.images.splice(index, 1);
    },
    /**角色门控：与后端 RepairService.assertActionRole 保持一致 */
    canAct(row, action) {
      if (this.isAdminUser()) { return true; }
      const meId = String(this.currentUser().id || '');
      if (!meId) { return false; }
      if (action === 'cancel') {
        return meId === String(row.tenantId) || meId === String(row.landlordId);
      }
      if (action === 'confirm') {
        return meId === String(row.tenantId);
      }
      return meId === String(row.landlordId);
    },
    actionsOf(row) {
      const all = this.actions[row.status] || [];
      const self = this;
      return all.filter(function (a) { return self.canAct(row, a.action); });
    },
    doAction(row, action) {
      //操作进行中禁用整行按钮，并忽略重复触发
      if (this.actingId) { return; }
      const id = row.id;
      this.actingId = id;
      if (action === 'cancel') {
        this.$prompt('请输入取消原因', '取消工单', { inputPattern: /\S+/, inputErrorMessage: '原因不能为空' })
          .then(function (r) {
            return v2.repairAction(id, action, { reason: r.value });
          })
          .then(function () {
            this.$message.success('操作成功');
            this.loadList();
          }.bind(this))
          .catch(this.onError)
          .then(function () { this.actingId = ''; }.bind(this));
        return;
      }
      if (action === 'confirm') {
        this.$prompt('验收评分 1~5（可留空）', '验收工单', { inputPattern: /^$|^[1-5]$/, inputErrorMessage: '评分只能是 1~5' })
          .then(function (r) {
            const payload = {};
            if (r.value) { payload.score = Number(r.value); }
            return v2.repairAction(id, action, payload);
          })
          .then(function () {
            this.$message.success('已验收');
            this.loadList();
          }.bind(this))
          .catch(this.onError)
          .then(function () { this.actingId = ''; }.bind(this));
        return;
      }
      v2.repairAction(id, action, {}).then(function () {
        this.$message.success('操作成功');
        this.loadList();
      }.bind(this)).catch(this.onError).then(function () { this.actingId = ''; }.bind(this));
    },
    createRepair() {
      if (!this.form.houseId || !this.form.description) {
        this.$message.warning('房源 ID 与问题描述必填');
        return;
      }
      this.creating = true;
      const payload = {
        houseId: this.form.houseId,
        type: this.form.type,
        description: this.form.description,
        images: this.form.images
      };
      if (this.form.leaseId) { payload.leaseId = this.form.leaseId; }
      v2.createRepair(payload).then(function (res) {
        this.$message.success('报修已创建：' + res.repairId);
        this.createVisible = false;
        this.loadList();
      }.bind(this)).catch(this.onError).then(function () { this.creating = false; }.bind(this));
    },
    statusLabel(s) { return enumLabel(this.statuses, s); },
    typeLabel(t) { return enumLabel(this.types, t); },
    imgUrl(url) {
      if (!url) { return ''; }
      if (/^http(s)?:\/\//.test(url)) { return url; }
      if (String(url).indexOf('/images/') === 0) { return base.baseUrl + url; }
      return base.picLocal + url;
    },
    tagType(s) {
      if (s === 'CANCELLED') return 'danger';
      if (s === 'ACCEPTED_BY_TENANT') return 'success';
      if (s === 'CREATED') return 'warning';
      return '';
    },
    onError: function (err) { onErr(this, err, 'repair'); }
  }
};
</script>

<style scoped>
.v2-page { padding: 12px; }
.sub-title { margin: 12px 0 8px; font-weight: 600; font-size: 13px; color: #1f2d3d; }
.thumb { width: 64px; height: 64px; margin-right: 8px; border-radius: 4px; }
.thumb-list { margin-top: 8px; }
.thumb-box { position: relative; display: inline-block; }
.remove { position: absolute; right: 4px; top: 2px; color: #fff; background: rgba(0, 0, 0, .5); border-radius: 50%; cursor: pointer; }
.upload-tip { font-size: 12px; color: #909399; margin-top: 4px; }
</style>
