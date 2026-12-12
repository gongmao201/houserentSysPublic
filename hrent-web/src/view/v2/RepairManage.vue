<template>
  <div class="v2-page">
    <div class="page-head">
      <div>
        <div class="page-title">报修工单</div>
        <div class="page-sub">状态流转：待接单 → 已接单 → 上门中 → 已完成 → 已验收</div>
      </div>
      <div class="page-actions">
        <el-button size="small" icon="el-icon-refresh" :loading="loading" @click="refresh">刷新列表</el-button>
        <el-button size="small" type="primary" icon="el-icon-plus" v-if="canCreate()" @click="openCreate">新建报修</el-button>
      </div>
    </div>

    <!-- 状态 Tab：计数用 pageSize=1 的轻请求懒取，不阻塞主列表 -->
    <el-tabs v-model="statusTab" class="status-tabs" @tab-click="onTabChange">
      <el-tab-pane v-for="tab in tabs" :key="tab.value" :name="tab.value">
        <span slot="label">
          {{ tab.label }}
          <span v-if="tab.value !== 'ALL' && counts[tab.value] !== undefined" class="tab-count tabular-nums">{{ counts[tab.value] }}</span>
        </span>
      </el-tab-pane>
    </el-tabs>

    <el-card class="list-card" shadow="never">
      <ListState
        :loading="loading"
        :error="loadErr"
        :empty="!loading && !loadErr && list.length === 0"
        empty-text="暂无报修工单"
        @retry="loadList"
      >
        <template slot="empty-action">
          <el-button size="small" v-if="canCreate()" @click="openCreate">新建报修</el-button>
        </template>
        <el-table :data="list" border size="small" style="width: 100%">
          <el-table-column prop="id" label="工单号" width="150" show-overflow-tooltip></el-table-column>
          <el-table-column prop="houseId" label="房源 ID" width="150" show-overflow-tooltip></el-table-column>
          <el-table-column label="类型" width="110">
            <template slot-scope="scope">{{ typeLabel(scope.row.type) }}</template>
          </el-table-column>
          <el-table-column prop="description" label="描述" show-overflow-tooltip></el-table-column>
          <el-table-column label="状态" width="120">
            <template slot-scope="scope">
              <!-- 未知状态原来是空 tag：只剩一个无字色块，看起来像渲染坏了 -->
              <el-tag v-if="statusKnown(scope.row.status)" :type="tagType(scope.row.status)">{{ statusLabel(scope.row.status) }}</el-tag>
              <span v-else class="muted" :title="String(scope.row.status)">未知状态</span>
            </template>
          </el-table-column>
          <el-table-column prop="createTime" label="创建时间" width="170"></el-table-column>
          <el-table-column label="操作" width="216">
            <template slot-scope="scope">
              <el-button size="mini" :disabled="actingId === scope.row.id" @click="openDetail(scope.row.id)">详情</el-button>
              <el-button
                v-for="a in actionsOf(scope.row)"
                :key="a.action"
                size="mini"
                :type="a.action === 'cancel' ? 'danger' : 'primary'"
                :disabled="actingId === scope.row.id"
                @click="doAction(scope.row, a.action)"
              >{{ a.label }}</el-button>
            </template>
          </el-table-column>
        </el-table>
      </ListState>

      <el-pagination
        v-if="!loading && !loadErr && list.length"
        style="margin-top: 12px"
        background
        layout="total, prev, pager, next"
        :total="page.count"
        :page-size="page.pageSize"
        :current-page="page.pageNo"
        @current-change="onPageChange"
      ></el-pagination>
    </el-card>

    <!-- 520px 详情抽屉：5 步状态条 + 图文 + 时间线 + 动作条 -->
    <el-drawer
      :visible.sync="detailVisible"
      size="520px"
      append-to-body
      custom-class="repair-drawer"
    >
      <div slot="title" class="drawer-title">
        <span class="drawer-title__main">工单详情</span>
        <span v-if="detail" class="drawer-title__sub">{{ detail.id }}</span>
      </div>

      <!-- 详情未到时先开抽屉并给骨架：原来 detail 赋值后才打开抽屉，v-loading 永远是 false -->
      <div v-if="detailLoading && !detail" class="drawer-body drawer-body--loading" v-loading="true"></div>
      <div v-if="detail" class="drawer-body">
        <el-steps
          :active="stepActive"
          finish-status="success"
          simple
          class="steps"
          :class="{ 'is-cancelled': detail.status === 'CANCELLED' }"
        >
          <el-step v-for="s in steps" :key="s" :title="statusLabel(s)"></el-step>
        </el-steps>
        <el-alert
          v-if="detail.status === 'CANCELLED'"
          type="danger"
          :closable="false"
          show-icon
          :title="'工单已取消' + (detail.cancelReason ? '：' + detail.cancelReason : '')"
          class="cancel-alert"
        ></el-alert>

        <el-descriptions :column="2" border size="small">
          <el-descriptions-item label="状态">{{ statusKnown(detail.status) ? statusLabel(detail.status) : '未知状态' }}</el-descriptions-item>
          <el-descriptions-item label="类型">{{ typeLabel(detail.type) }}</el-descriptions-item>
          <el-descriptions-item label="房源">{{ detail.houseId }}</el-descriptions-item>
          <el-descriptions-item label="租约">{{ detail.leaseId || '—' }}</el-descriptions-item>
          <el-descriptions-item label="租客">{{ detail.tenantId }}</el-descriptions-item>
          <el-descriptions-item label="房东">{{ detail.landlordId }}</el-descriptions-item>
          <el-descriptions-item label="期望上门">{{ detail.expectTime || '—' }}</el-descriptions-item>
          <el-descriptions-item label="验收评分">{{ detail.tenantScore || '—' }}</el-descriptions-item>
          <el-descriptions-item label="问题描述" :span="2">{{ detail.description }}</el-descriptions-item>
        </el-descriptions>

        <div class="sub-title">现场图片</div>
        <div v-if="detailImages.length" class="thumb-list">
          <el-image
            v-for="(src, i) in detailImages"
            :key="i"
            :src="src"
            :preview-src-list="detailImages"
            class="thumb"
            fit="cover"
          ></el-image>
        </div>
        <div v-else class="muted">未上传现场图片</div>

        <div class="sub-title">处理时间线</div>
        <el-timeline v-if="detail.logs && detail.logs.length">
          <el-timeline-item v-for="(log, i) in detail.logs" :key="i" :timestamp="log.createdAt || ''">
            {{ log.fromStatus ? statusLabel(log.fromStatus) : '提交' }} →
            {{ statusLabel(log.toStatus) }}（{{ roleLabel(log.operatorRole) }}）{{ log.remark }}
          </el-timeline-item>
        </el-timeline>
        <div v-else class="muted">暂无流转日志</div>

        <!-- AI 融入业务动作：分诊结果在工单详情内生成，不改工单状态 -->
        <div class="sub-title">AI 智能分诊</div>
        <div class="ai-inline">
          <el-button
            size="mini"
            icon="el-icon-magic-stick"
            :loading="aiTriage.loading"
            @click="runAiTriage"
          >AI 智能分诊</el-button>
          <span class="muted">只给分类 / 紧急度 / 建议，不会修改工单状态</span>
        </div>
        <AiSuggestionPanel
          v-if="aiTriage.result || aiTriage.error"
          class="ai-panel-wrap"
          title="分诊建议"
          desc="人工确认后再决定处理方与优先级"
          :loading="aiTriage.loading"
          :error="aiTriage.error"
          :result="aiTriage.result"
          :adopted="aiTriage.adopted"
          :degraded="aiTriage.result && aiTriage.result.degraded"
          @retry="runAiTriage"
          @adopt="adoptAiTriage"
          @ignore="aiTriage.result = null"
        >
          <template slot="result" slot-scope="s">
            <div class="ai-triage-tags">
              <el-tag size="mini" :type="s.result.urgency === 'EMERGENCY' ? 'danger' : 'warning'">{{ s.result.urgency }}</el-tag>
              <el-tag size="mini">{{ s.result.category }}</el-tag>
            </div>
            <p class="ai-triage-vendor"><b>建议处理方：</b>{{ s.result.vendor }}</p>
            <ul class="ai-triage-tips">
              <li v-for="tip in (s.result.safetyTips || [])" :key="tip">{{ tip }}</li>
            </ul>
          </template>
        </AiSuggestionPanel>
      </div>

      <!-- el-drawer 没有 footer 插槽：动作条放在默认插槽内 sticky 贴底 -->
      <div class="drawer-footer">
        <el-button size="small" @click="detailVisible = false">关闭</el-button>
        <el-button
          v-for="a in detailActions"
          :key="a.action"
          size="small"
          :type="a.action === 'cancel' ? 'danger' : 'primary'"
          :disabled="!!actingId"
          @click="doAction(detail, a.action)"
        >{{ a.label }}</el-button>
      </div>
    </el-drawer>

    <el-dialog title="新建报修" :visible.sync="createVisible" width="540px" :close-on-click-modal="false">
      <el-alert
        type="info"
        :closable="false"
        show-icon
        title="后端红线：只有该房源「当前生效租约」的租客可提交（管理员可补录）"
        style="margin-bottom: 12px"
      ></el-alert>
      <!-- [UI-18] rules 校验，错误定位到字段 -->
      <el-form ref="createForm" :model="form" :rules="formRules" label-width="100px" size="small">
        <el-form-item label="房源 ID" prop="houseId" required>
          <!-- 可搜索下拉 + allow-create：保留手填房源 ID 的补录能力 -->
          <el-select
            v-model="form.houseId"
            filterable
            allow-create
            default-first-option
            clearable
            :loading="houseLoading"
            placeholder="选择或直接输入房源 ID"
            style="width: 100%"
          >
            <el-option v-for="h in houseOptions" :key="h.value" :label="h.label" :value="h.value"></el-option>
          </el-select>
        </el-form-item>
        <el-form-item label="租约 ID"><el-input v-model="form.leaseId" placeholder="可留空，有租约时建议填写"></el-input></el-form-item>
        <el-form-item label="类型">
          <el-select v-model="form.type">
            <el-option v-for="t in types" :label="t.label" :value="t.value" :key="t.value"></el-option>
          </el-select>
        </el-form-item>
        <el-form-item label="问题描述" prop="description" required>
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
import ListState from '../../components/ListState';
import AiSuggestionPanel from '../../components/AiSuggestionPanel';
import {
  REPAIR_STATUSES,
  REPAIR_TYPES,
  REPAIR_ACTIONS,
  REPAIR_STEPS,
  REPAIR_OPERATOR_ROLES,
  hasEnum
} from '../../constants/enums';

const TAB_ALL = 'ALL';

export default {
  name: 'RepairManage',
  components: { ListState, AiSuggestionPanel },
  data() {
    return {
      loading: false,
      loadErr: null,
      creating: false,
      // [UI-18] 新建报修表单校验规则
      formRules: {
        houseId: [{ required: true, message: '请选择或输入房源 ID', trigger: 'change' }],
        description: [{ required: true, message: '请填写问题描述', trigger: 'blur' }]
      },
      actingId: '',
      status: '',
      statusTab: TAB_ALL,
      counts: {},
      list: [],
      page: { pageNo: 1, pageSize: 10, count: 0 },
      statuses: REPAIR_STATUSES,
      types: REPAIR_TYPES,
      steps: REPAIR_STEPS,
      actions: REPAIR_ACTIONS,
      operatorRoles: REPAIR_OPERATOR_ROLES,
      detailVisible: false,
      detailLoading: false,
      detail: null,
      createVisible: false,
      houseOptions: [],
      houseLoading: false,
      form: { houseId: '', leaseId: '', type: 'WATER', description: '', images: [] },
      //AI 智能分诊：工单详情内触发，只给建议
      aiTriage: { loading: false, error: '', result: null, adopted: false }
    };
  },
  computed: {
    tabs() {
      return [{ value: TAB_ALL, label: '全部' }].concat(this.statuses);
    },
    detailImages() {
      const self = this;
      return ((this.detail && this.detail.images) || []).map(function (img) { return self.imgUrl(img.url); });
    },
    /**当前状态在 5 步流转条上的位置；终态（已验收）全部置为完成 */
    stepActive() {
      if (!this.detail) { return 0; }
      const idx = this.steps.indexOf(this.detail.status);
      if (idx < 0) { return 0; }
      return idx === this.steps.length - 1 ? this.steps.length : idx;
    },
    /**抽屉底部动作：与列表行同一套角色门控 */
    detailActions() {
      return this.detail ? this.actionsOf(this.detail) : [];
    }
  },
  created() {
    // [docs61-2.3] 工作台待办深链 ?status=CREATED：落地即切到对应状态 tab（非法值忽略）
    const q = (this.$route && this.$route.query) || {};
    const st = String(q.status || '');
    if (st && this.statuses.some(function (s) { return s.value === st; })) {
      this.status = st;
      this.statusTab = st;
    }
  },
  mounted() {
    this.loadList();
    this.loadCounts();
  },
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
    onTabChange(tab) {
      this.status = tab.name === TAB_ALL ? '' : tab.name;
      this.refresh();
    },
    loadList() {
      const params = { pageNo: this.page.pageNo, pageSize: this.page.pageSize };
      if (this.status) { params.status = this.status; }
      fetchList(this, v2.myRepairs, params);
    },
    /**各状态计数：pageSize=1 只读 count，失败不影响主列表 */
    loadCounts() {
      const self = this;
      Promise.all(this.statuses.map(function (s) {
        return v2.myRepairs({ status: s.value, pageNo: 1, pageSize: 1 })
          .then(function (res) { return { key: s.value, count: Number(res.count || 0) }; })
          .catch(function () { return { key: s.value, count: undefined }; });
      })).then(function (rows) {
        const next = {};
        rows.forEach(function (row) {
          if (row.count !== undefined) { next[row.key] = row.count; }
        });
        self.counts = next;
      });
    },
    onPageChange(p) { this.page.pageNo = p; this.loadList(); },
    openDetail(id) {
      // 换一条工单才清空旧详情；同一条刷新（动作后/409 后）保留内容避免闪屏
      if (!this.detail || this.detail.id !== id) { this.detail = null; }
      this.detailLoading = true;
      this.detailVisible = true;
      v2.repairDetail(id).then(function (res) {
        this.detail = res;
      }.bind(this)).catch(function (err) {
        this.onError(err);
        // 详情拉不到时不要留一个空壳抽屉：错误已由 onErr 提示，这里直接关掉
        if (!this.detail) { this.detailVisible = false; }
      }.bind(this)).then(function () {
        this.detailLoading = false;
      }.bind(this));
    },
    /**AI 智能分诊：只返回分类/紧急度/处理方建议，不修改工单 */
    runAiTriage() {
      if (!this.detail || !this.detail.id) {
        this.$message.warning('请先打开工单详情');
        return;
      }
      this.aiTriage.loading = true;
      this.aiTriage.error = '';
      this.aiTriage.adopted = false;
      const self = this;
      v2.repairTriage({ repairId: this.detail.id, description: this.detail.description || '' })
        .then(function (res) { self.aiTriage.result = res; })
        .catch(function (err) {
          self.aiTriage.result = null;
          self.aiTriage.error = (err && err.message) || 'AI 分诊失败';
        })
        .then(function () { self.aiTriage.loading = false; });
    },
    /**人工确认分诊：仅提示采纳，不会自动流转工单状态 */
    adoptAiTriage(result) {
      if (!result) {
        this.$message.warning('AI 结果为空，无法采纳');
        return;
      }
      this.aiTriage.adopted = true;
      this.$message.success('已确认分诊建议，请手动执行对应操作');
    },
    openCreate() {
      this.form = { houseId: '', leaseId: '', type: 'WATER', description: '', images: [] };
      this.createVisible = true;
      this.loadHouseOptions();
    },
    /**
     * 房源下拉候选：复用存量 findPage（返回全量行），一次性取 200 条后本地过滤。
     * 后端 findByRole 不支持关键字检索，真正的远程搜索需 BE 支持（见交付「风险与未决项」）。
     */
    loadHouseOptions() {
      if (this.houseOptions.length || this.houseLoading) { return; }
      this.houseLoading = true;
      this.$network.findHousePageJson({ pageNo: 1, pageSize: 200 }).then(function (res) {
        if (res.data.code == '200') {
          const list = (res.data.data && res.data.data.list) || [];
          this.houseOptions = list.map(function (row) {
            return { value: row.id, label: (row.address || '房源') + '（' + row.id + '）' };
          });
        }
      }.bind(this)).catch(function (err) {
        console.warn('[repair] 房源候选加载失败，可手填房源 ID', err);
      }).then(function () {
        this.houseLoading = false;
      }.bind(this));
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
            this.afterAction(id);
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
            this.afterAction(id);
          }.bind(this))
          .catch(this.onError)
          .then(function () { this.actingId = ''; }.bind(this));
        return;
      }
      if (action === 'complete') {
        // docs/13 §4.4：complete 接受 {remark, images[]}，remark 可留空
        this.$prompt('完成备注（可留空，≤255 字）', '完成工单', {
          inputPattern: /^.{0,255}$/,
          inputErrorMessage: '备注不能超过 255 字',
          inputPlaceholder: '例如：已更换下水接口并试水 30 分钟'
        })
          .then(function (r) {
            const payload = {};
            if (r.value) { payload.remark = r.value; }
            return v2.repairAction(id, action, payload);
          })
          .then(function () {
            this.$message.success('操作成功');
            this.afterAction(id);
          }.bind(this))
          .catch(this.onError)
          .then(function () { this.actingId = ''; }.bind(this));
        return;
      }
      v2.repairAction(id, action, {}).then(function () {
        this.$message.success('操作成功');
        this.afterAction(id);
      }.bind(this)).catch(this.onError).then(function () { this.actingId = ''; }.bind(this));
    },
    /**动作成功后：刷新列表 + 计数，抽屉开着就同步刷新详情 */
    afterAction(id) {
      this.loadList();
      this.loadCounts();
      if (this.detailVisible && this.detail && this.detail.id === id) {
        this.openDetail(id);
      }
    },
    /**409（抢单失败/状态已变更）：onErr 已弹警告，这里重拉列表与抽屉详情 */
    reloadAfterConflict() {
      this.loadList();
      this.loadCounts();
      if (this.detailVisible && this.detail) {
        this.openDetail(this.detail.id);
      }
    },
    createRepair() {
      // [UI-18] 改走 rules 校验，错误定位到字段
      this.$refs.createForm.validate(valid => {
        if (!valid) return;
        this.submitRepair();
      });
    },
    submitRepair() {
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
        this.loadCounts();
      }.bind(this)).catch(this.onError).then(function () { this.creating = false; }.bind(this));
    },
    statusLabel(s) { return enumLabel(this.statuses, s); },
    /**未知状态不能把后端原值直接当标签显示（例如数字 9） */
    statusKnown(s) { return hasEnum(this.statuses, s); },
    typeLabel(t) { return enumLabel(this.types, t); },
    roleLabel(r) { return enumLabel(this.operatorRoles, r) || '—'; },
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
.v2-page { padding: 0; }
.page-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  margin-bottom: var(--space-3);
}
.page-title {
  font-size: var(--font-h1);
  font-weight: 700;
  color: var(--text-primary);
}
.page-sub {
  margin-top: var(--space-1);
  font-size: var(--font-caption);
  color: var(--text-muted);
}
.page-actions {
  display: flex;
  gap: var(--space-2);
}
.status-tabs {
  margin-bottom: var(--space-3);
}
.tab-count {
  margin-left: var(--space-1);
  padding: 0 6px;
  border-radius: var(--radius-pill);
  background: var(--brand-primary-soft);
  color: var(--brand-primary);
  font-size: var(--font-caption);
  line-height: 18px;
}
.list-card {
  border-color: var(--border-light);
}
.drawer-title {
  display: flex;
  flex-direction: column;
}
.drawer-title__main {
  font-size: var(--font-h2);
  font-weight: 600;
  color: var(--text-primary);
}
.drawer-title__sub {
  margin-top: var(--space-1);
  font-size: var(--font-caption);
  color: var(--text-muted);
  word-break: break-all;
}
.steps {
  margin-bottom: var(--space-3);
}
/* 已取消：整条流转条置灰 */
.steps.is-cancelled {
  opacity: 0.45;
  filter: grayscale(1);
}
.cancel-alert {
  margin-bottom: var(--space-3);
}
.sub-title {
  margin: var(--space-4) 0 var(--space-2);
  font-weight: 600;
  font-size: var(--font-body);
  color: var(--text-primary);
}
.muted {
  font-size: var(--font-caption);
  color: var(--text-muted);
}
/* AI 智能分诊 */
.ai-inline {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
}
.ai-panel-wrap {
  margin-top: var(--space-3);
}
.ai-triage-tags {
  margin-bottom: var(--space-2);
}
.ai-triage-tags .el-tag {
  margin-right: var(--space-1);
}
.ai-triage-vendor {
  margin: var(--space-2) 0;
  color: var(--text-secondary);
}
.ai-triage-tips {
  margin: var(--space-2) 0;
  padding-left: 20px;
  color: var(--text-secondary);
  line-height: 1.8;
}
.thumb {
  width: 80px;
  height: 80px;
  margin-right: var(--space-2);
  border-radius: var(--radius-btn);
}
/* 抽屉详情骨架占位：保证 loading 期间有可展示的高度 */
.drawer-body--loading {
  min-height: 240px;
}
.thumb-list { margin-top: var(--space-2); }
.thumb-box { position: relative; display: inline-block; }
.remove {
  position: absolute;
  right: var(--space-1);
  top: 2px;
  color: var(--text-inverse);
  background: var(--overlay-dark);
  border-radius: 50%;
  cursor: pointer;
}
.upload-tip {
  font-size: var(--font-caption);
  color: var(--text-muted);
  margin-top: var(--space-1);
}
.drawer-footer {
  position: sticky;
  bottom: 0;
  /* 横向铺满抽屉，抵消 el-drawer__body 的左右内边距（见 element-overrides.css） */
  margin: var(--space-4) calc(-1 * var(--space-5)) 0;
  padding: var(--space-3) var(--space-5) var(--space-4);
  background: var(--bg-card);
  border-top: 1px solid var(--border-light);
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
}
</style>
