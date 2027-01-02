<template>
  <div class="v2-page">
    <PageHeader eyebrow="账单与资金" title="账单管理" sub="线下转账 → 租客标记已缴 → 房东核验确认到账">
      <template v-slot:actions>
        <el-button size="small" type="primary" v-if="isManagerUser()" @click="openGenerate">生成账单</el-button>
        <el-button size="small" icon="el-icon-refresh" :loading="loading" @click="search">刷新</el-button>
        <!-- [FIX-cta] 手动月结是低频管理员动作，原先用 type=warning 抢走全页唯一强调色，
             与「待确认队列」的橙色徽标互相干扰；降为普通按钮，强调色留给队列计数 -->
        <el-button size="small" v-if="isAdminUser()" @click="schedulerVisible = true">手动月结</el-button>
      </template>
    </PageHeader>

    <el-alert
      v-if="roleOf() === 0"
      type="info"
      :closable="false"
      show-icon
      title="租客视角：线下转账后点「标记已缴」，等待房东确认到账"
      class="role-alert"
    ></el-alert>

    <!-- 待确认队列前置：凭证缩略图 + 一键核销（房东/管理员） -->
    <el-card v-if="isManagerUser()" class="pending-card" shadow="never">
      <div slot="header" class="pending-head">
        <span class="pending-title">待确认队列</span>
        <el-tag v-if="pendingCount" type="warning" size="mini">{{ pendingCount }} 笔待核销</el-tag>
        <span v-else class="muted">暂无待核销账单</span>
      </div>
      <!-- [FIX-queue] 原先无表头，账期/房源/租客/金额全靠行内相对位置区分，「无凭证」易被误读成金额单位；
           改成固定列宽的栅格 + 表头，金额右对齐 -->
      <div class="queue-row queue-row--head" v-if="pendingList.length">
        <span class="q-period">账期</span>
        <span class="q-house">房源</span>
        <span class="q-tenant">租客</span>
        <span class="q-amount">应收</span>
        <span class="q-voucher">凭证</span>
        <span class="q-action">操作</span>
      </div>
      <ListState
        :loading="pendingLoading"
        :error="pendingErr"
        :empty="!pendingLoading && !pendingErr && pendingList.length === 0"
        empty-text="暂无待核销账单"
        :rows="2"
        @retry="loadPendingQueue"
      >
        <div class="queue-row" v-for="row in pendingList" :key="row.id">
          <span class="q-period tabular-nums">{{ row.period }}</span>
          <span class="q-house" :title="row.houseTitle || row.houseId">{{ row.houseTitle || row.houseId || '—' }}</span>
          <!-- [FIX-id] 原先直出 tenantId（SEEDT4 这类库内主键），业务用户读不懂且泄露内部编号 -->
          <span class="q-tenant" :title="tenantLabel(row)">{{ tenantLabel(row) }}</span>
          <MoneyText class="q-amount" :fen="row.amountFen"></MoneyText>
          <span class="q-voucher">
            <el-image
              v-if="row.voucherPic"
              :src="voucherUrl(row.voucherPic)"
              :preview-src-list="[voucherUrl(row.voucherPic)]"
              class="voucher-thumb"
              fit="cover"
            >
              <!-- 凭证图 404 时 Element 默认渲染「加载失败」四个字，在 36px 缩略图里会竖排溢出行高 -->
              <div slot="error" class="voucher-thumb voucher-thumb--error" title="凭证图片加载失败">!</div>
            </el-image>
            <span v-else class="muted">无</span>
          </span>
          <span class="q-action">
            <el-button
              size="mini"
              type="primary"
              plain
              :loading="confirmingId === row.id"
              :disabled="!canConfirm(row)"
              @click="confirm(row.id)"
            >核验并确认已缴</el-button>
          </span>
        </div>
      </ListState>
    </el-card>

    <el-card class="list-card" shadow="never">
      <el-form :inline="true" size="small" class="filter-bar">
        <el-form-item label="账期"><el-input v-model="period" clearable placeholder="YYYY-MM" style="width: 130px"></el-input></el-form-item>
        <el-form-item label="状态">
          <el-select v-model="status" clearable placeholder="全部" style="width: 140px">
            <el-option v-for="s in statuses" :label="s.label" :value="s.value" :key="s.value"></el-option>
          </el-select>
        </el-form-item>
        <!-- [docs61-2.1 N9] 查询降为 plain：首屏实心只留「生成账单」 -->
        <el-button type="primary" plain size="small" :loading="loading" @click="search">查询</el-button>
        <el-button size="small" @click="loadPending">待确认队列</el-button>
      </el-form>

      <ListState
        :loading="loading"
        :error="loadErr"
        :empty="!loading && !loadErr && list.length === 0"
        empty-text="暂无账单"
        @retry="loadList"
      >
        <el-table :data="list" size="small" style="width: 100%">
          <el-table-column prop="period" label="账期" width="100"></el-table-column>
          <el-table-column prop="houseTitle" label="房源" show-overflow-tooltip></el-table-column>
          <el-table-column label="应收(元)" width="120" align="right">
            <template slot-scope="scope"><MoneyText :fen="scope.row.amountFen"></MoneyText></template>
          </el-table-column>
          <el-table-column label="已收(元)" width="120" align="right">
            <template slot-scope="scope"><MoneyText :fen="scope.row.paidFen"></MoneyText></template>
          </el-table-column>
          <el-table-column label="状态" width="120">
            <template slot-scope="scope">
              <!-- [docs65-2.0.0] 状态改用统一的 StatusBadge（文案与配色都取 constants/enums，
                   不再在本页维护第二份 tagType 映射）；未知状态仍显式提示，不渲染成无字空色块 -->
              <StatusBadge v-if="statusKnown(scope.row.billStatus)" type="bill" :value="scope.row.billStatus"></StatusBadge>
              <span v-else class="muted" :title="'未知账单状态：' + scope.row.billStatus">未知状态</span>
            </template>
          </el-table-column>
          <el-table-column prop="payableDate" label="应缴日" width="120"></el-table-column>
          <el-table-column label="操作" width="320">
            <template slot-scope="scope">
              <!-- [FIX-cta] 一行五颗实体按钮会把重点摊平；查看类改文字链，只保留状态推进为实体 -->
              <el-button size="mini" type="text" @click="openDetail(scope.row.id)">明细</el-button>
              <el-button size="mini" type="text" v-if="canAddItem(scope.row)" @click="openItem(scope.row)">追加明细</el-button>
              <el-button size="mini" plain v-if="canMark(scope.row)" @click="openMark(scope.row)">标记已缴</el-button>
              <el-button size="mini" type="primary" plain v-if="canConfirm(scope.row)" @click="confirm(scope.row.id)">确认到账</el-button>
              <!-- AI 融入业务动作：催缴话术生成在账单行上，不再另开演示页 -->
              <el-button size="mini" type="text" icon="el-icon-magic-stick" @click="openAiScript(scope.row)">催缴话术</el-button>
            </template>
          </el-table-column>
        </el-table>
      </ListState>

      <el-pagination
        v-if="!pendingView && !loading && !loadErr && list.length"
        style="margin-top: 12px"
        background
        layout="total, prev, pager, next"
        :total="page.count"
        :page-size="page.pageSize"
        :current-page="page.pageNo"
        @current-change="onPageChange"
      ></el-pagination>
    </el-card>

    <el-dialog title="账单明细" :visible.sync="detailVisible" width="600px">
      <div v-if="detail">
        <p><b>账期：</b>{{ detail.period }}　<b>状态：</b>{{ statusKnown(detail.billStatus) ? statusLabel(detail.billStatus) : '未知状态' }}</p>
        <p><b>应收：</b><MoneyText :fen="detail.amountFen"></MoneyText>　<b>已收：</b><MoneyText :fen="detail.paidFen"></MoneyText></p>
        <p><b>应缴日：</b>{{ detail.payableDate || '—' }}　<b>确认时间：</b>{{ detail.confirmAt || '—' }}</p>
        <p v-if="detail.channel"><b>缴费渠道：</b>{{ channelLabel(detail.channel) }}</p>
        <div v-if="detail.voucherPic" class="detail-voucher">
          <b>凭证：</b>
          <el-image
            :src="voucherUrl(detail.voucherPic)"
            :preview-src-list="[voucherUrl(detail.voucherPic)]"
            class="voucher-thumb"
            fit="cover"
          ></el-image>
          <span class="muted">{{ detail.voucherPic }}</span>
        </div>
        <el-table :data="detail.items || []" size="mini">
          <el-table-column label="项目" width="140">
            <template slot-scope="s">{{ itemTypeLabel(s.row.itemType) }}</template>
          </el-table-column>
          <el-table-column label="金额(元)" align="right"><template slot-scope="s"><MoneyText :fen="s.row.amountFen"></MoneyText></template></el-table-column>
          <el-table-column prop="remark" label="备注"></el-table-column>
        </el-table>
        <p class="muted sum-check">
          明细合计 <MoneyText :fen="itemsTotalFen"></MoneyText> / 应收 <MoneyText :fen="detail.amountFen"></MoneyText>
          <el-tag v-if="itemsTotalFen !== Number(detail.amountFen || 0)" type="danger" size="mini">不一致</el-tag>
          <el-tag v-else type="success" size="mini">一致</el-tag>
        </p>
      </div>
      <div slot="footer">
        <el-button size="small" v-if="detail && canAddItem(detail)" @click="openItem(detail)">追加明细</el-button>
        <el-button size="small" @click="detailVisible = false">关闭</el-button>
      </div>
    </el-dialog>

    <el-dialog title="生成账单" :visible.sync="generateVisible" width="440px">
      <!-- [UI-18] rules 校验，错误定位到字段 -->
      <el-form ref="genForm" :model="genForm" :rules="genRules" label-width="100px" size="small">
        <el-form-item label="租约 ID" prop="rentingId"><el-input v-model="genForm.rentingId"></el-input></el-form-item>
        <el-form-item label="账期" prop="period"><el-input v-model="genForm.period" placeholder="2026-11"></el-input></el-form-item>
      </el-form>
      <div slot="footer"><el-button @click="generateVisible = false">取消</el-button><el-button type="primary" :loading="generating" @click="generate">生成</el-button></div>
    </el-dialog>

    <el-dialog title="追加费用明细" :visible.sync="itemVisible" width="480px" :close-on-click-modal="false">
      <el-alert
        type="info"
        :closable="false"
        show-icon
        title="仅「待缴 / 逾期」的账单可追加，追加后应收金额同步增加"
        style="margin-bottom: 12px"
      ></el-alert>
      <el-form ref="itemForm" :model="itemForm" :rules="itemRules" label-width="110px" size="small">
        <el-form-item label="账单 ID"><span>{{ itemForm.id }}</span></el-form-item>
        <el-form-item label="费用类型">
          <el-select v-model="itemForm.itemType">
            <el-option v-for="t in itemTypes" :key="t.value" :label="t.label" :value="t.value"></el-option>
          </el-select>
        </el-form-item>
        <el-form-item label="金额(元)" prop="yuan"><el-input v-model="itemForm.yuan" placeholder="例如 120.50"></el-input></el-form-item>
        <el-form-item label="备注"><el-input v-model="itemForm.remark" :maxlength="200"></el-input></el-form-item>
      </el-form>
      <div slot="footer">
        <el-button @click="itemVisible = false">取消</el-button>
        <el-button type="primary" :loading="itemSaving" @click="submitItem">提交</el-button>
      </div>
    </el-dialog>

    <el-dialog title="手动触发月结与逾期扫描" :visible.sync="schedulerVisible" width="520px" :close-on-click-modal="false">
      <el-alert
        type="warning"
        :closable="false"
        show-icon
        title="仅管理员可用；与定时任务同一套逻辑，可重复执行（幂等跳过已生成账期）"
        style="margin-bottom: 12px"
      ></el-alert>
      <el-form :model="schedulerForm" label-width="130px" size="small">
        <el-form-item label="账期"><el-input v-model="schedulerForm.period" placeholder="留空取当前月，如 2026-11"></el-input></el-form-item>
        <el-form-item label="逾期扫描上限"><el-input-number v-model="schedulerForm.overdueLimit" :min="1" :max="500" :step="50"></el-input-number></el-form-item>
      </el-form>
      <div v-if="schedulerResult" class="sched-result">
        <p><b>月结：</b>候选 {{ schedulerResult.monthly.candidates }} 条，
          生成 {{ schedulerResult.monthly.generated }} 条，
          跳过 {{ schedulerResult.monthly.skipped }} 条，
          失败 {{ schedulerResult.monthly.failed }} 条</p>
        <p><b>逾期：</b>候选 {{ schedulerResult.overdue.candidates }} 条，
          通知 {{ schedulerResult.overdue.notified }} 条，
          跳过 {{ schedulerResult.overdue.skipped }} 条，
          失败 {{ schedulerResult.overdue.failed }} 条</p>
        <p v-if="schedulerResult.monthly.failures && schedulerResult.monthly.failures.length" class="sched-fail">
          失败明细：{{ schedulerResult.monthly.failures.join('；') }}
        </p>
      </div>
      <div slot="footer">
        <el-button @click="schedulerVisible = false">关闭</el-button>
        <el-button type="primary" :loading="schedulerRunning" @click="runScheduler">执行</el-button>
      </div>
    </el-dialog>

    <el-dialog title="标记已缴（线下转账）" :visible.sync="markVisible" width="460px">
      <el-form :model="markForm" label-width="110px" size="small">
        <el-form-item label="实缴金额(元)"><el-input v-model="markForm.yuan"></el-input></el-form-item>
        <el-form-item label="渠道">
          <el-select v-model="markForm.channel">
            <el-option v-for="c in channels" :key="c.value" :label="c.label" :value="c.value"></el-option>
          </el-select>
        </el-form-item>
        <el-form-item label="凭证路径"><el-input v-model="markForm.voucherPic" placeholder="/images/xxx.jpg"></el-input></el-form-item>
      </el-form>
      <div slot="footer"><el-button @click="markVisible = false">取消</el-button><el-button type="primary" :loading="marking" @click="markPaid">提交</el-button></div>
    </el-dialog>

    <!-- AI 催缴话术：账单行内触发的建议弹窗，只生成话术不发送 -->
    <el-dialog title="AI 催缴话术" :visible.sync="aiScriptVisible" width="560px" :close-on-click-modal="false">
      <p class="ai-script-tip">
        账期 {{ aiScript.bill ? aiScript.bill.period : '—' }}，
        应收 <MoneyText :fen="aiScript.bill ? aiScript.bill.amountFen : 0"></MoneyText>
      </p>
      <AiSuggestionPanel
        title="催缴话术建议"
        desc="只生成话术，不会自动发送；采纳后复制给租客"
        :loading="aiScript.loading"
        :error="aiScript.error"
        :result="aiScript.result"
        :adopted="aiScript.adopted"
        :degraded="aiScript.result && aiScript.result.degraded"
        fallback-hint="账单已结清或 AI 服务不可用，请手动联系租客"
        @retry="runAiScript"
        @adopt="adoptAiScript"
        @ignore="aiScript.result = null"
      >
        <template slot="result" slot-scope="s">
          <div v-for="item in (s.result.scripts || [])" :key="item.tone" class="ai-script-item">
            <div class="ai-script-tone">{{ item.tone }}</div>
            <div class="ai-script-text">{{ item.text }}</div>
          </div>
        </template>
      </AiSuggestionPanel>
      <div slot="footer">
        <el-button @click="aiScriptVisible = false">关闭</el-button>
        <el-button
          type="primary"
          :disabled="!aiScript.adopted"
          @click="copyAiScript"
        >复制已采纳话术</el-button>
      </div>
    </el-dialog>
  </div>
</template>

<script>
import { v2, fen2yuan, yuan2fen } from '../../network/v2';
import { onErr, enumLabel, fetchList } from './common';
import { base } from '../../config';
import ListState from '../../components/ListState';
import AiSuggestionPanel from '../../components/AiSuggestionPanel';
import MoneyText from '../../components/common/MoneyText';
import PageHeader from '../../components/common/PageHeader';
import StatusBadge from '../../components/common/StatusBadge';
import { BILL_STATUSES, BILL_ITEM_TYPES, BILL_ITEM_TYPES_ALL, BILL_CHANNELS, hasEnum } from '../../constants/enums';

export default {
  name: 'BillManage',
  components: { ListState, AiSuggestionPanel, MoneyText, PageHeader, StatusBadge },
  data() {
    return {
      loading: false,
      loadErr: null,
      pendingLoading: false,
      pendingErr: null,
      pendingList: [],
      pendingTotal: 0,
      confirmingId: '',
      generating: false,
      marking: false,
      itemSaving: false,
      schedulerRunning: false,
      pendingView: false,
      period: '',
      status: '',
      list: [],
      page: { pageNo: 1, pageSize: 10, count: 0 },
      statuses: BILL_STATUSES,
      itemTypes: BILL_ITEM_TYPES,
      itemTypesAll: BILL_ITEM_TYPES_ALL,
      channels: BILL_CHANNELS,
      detailVisible: false, detail: null,
      generateVisible: false, genForm: { rentingId: '', period: '' },
      // [UI-18] 表单校验规则：错误定位到字段
      genRules: {
        rentingId: [{ required: true, message: '请输入租约 ID', trigger: 'blur' }],
        period: [{ required: true, message: '请输入账期，如 2026-11', trigger: 'blur' }]
      },
      itemVisible: false, itemForm: { id: '', itemType: 'WATER', yuan: '', remark: '' },
      itemRules: {
        yuan: [
          { required: true, message: '请输入金额', trigger: 'blur' },
          { pattern: /^\d+(\.\d{1,2})?$/, message: '金额格式：数字，最多两位小数', trigger: 'blur' }
        ]
      },
      schedulerVisible: false, schedulerResult: null,
      schedulerForm: { period: '', overdueLimit: 200 },
      markVisible: false, markForm: { id: '', yuan: '', channel: 'offline_wechat', voucherPic: '' },
      //AI 催缴话术：账单行内触发，只生成建议
      aiScriptVisible: false,
      aiScript: { bill: null, loading: false, error: '', result: null, adopted: false }
    };
  },
  computed: {
    pendingCount() {
      // 用后端 count 而不是 list.length：队列一次只拉 50 条，>50 会少报
      // 但后端漏回 count 时不能显示「暂无待核销账单」而下面还有整行数据，回落到实际条数
      return this.pendingTotal || this.pendingList.length;
    },
    /**明细合计（分），用于与 amountFen 做一致性校验展示 */
    itemsTotalFen() {
      return ((this.detail && this.detail.items) || []).reduce(function (sum, item) {
        return sum + Number(item.amountFen || 0);
      }, 0);
    }
  },
  created() {
    // [docs61-2.3] 工作台待办深链：?status=MARKED / ?status=UNPAID 落地即带筛选
    const q = (this.$route && this.$route.query) || {};
    if (q.status) { this.status = String(q.status); }
    if (q.period) { this.period = String(q.period); }
  },
  mounted() {
    this.loadList();
    if (this.isManagerUser()) {
      this.loadPendingQueue();
    }
  },
  methods: {
    fen2yuan: fen2yuan,
    /**
     * 当前登录用户：先读 Vuex（Header 拿到 getLoginData 后会 commit，能触发重渲染），
     * 再回落到 localStorage（页面刷新时 Header 可能还没返回）。
     * 不能用 computed —— localStorage 不是响应式数据，会缓存住“还没登录”的空值。
     */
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
    isManagerUser() {
      const role = this.roleOf();
      return role === 2 || role === 1;
    },
    //查询入口：回到第 1 页，避免停在第 2+ 页时筛出空列表
    search() {
      this.page.pageNo = 1;
      this.loadList();
      if (this.isManagerUser()) {
        this.loadPendingQueue();
      }
    },
    loadList() {
      this.pendingView = false;
      const params = { pageNo: this.page.pageNo, pageSize: this.page.pageSize };
      if (this.period) { params.period = this.period; }
      if (this.status) { params.status = this.status; }
      fetchList(this, v2.myBills, params);
    },
    /**顶部待确认队列卡（房东/管理员）：只读展示，不影响下方全量表 */
    loadPendingQueue() {
      this.pendingLoading = true;
      this.pendingErr = null;
      v2.pendingBills({ pageNo: 1, pageSize: 50 }).then(function (res) {
        this.pendingList = res.list || [];
        this.pendingTotal = Number(res.count || 0);
      }.bind(this)).catch(function (err) {
        this.pendingErr = (err === 'cancel' || err === 'close') ? null : err;
        this.onError(err);
      }.bind(this)).then(function () {
        this.pendingLoading = false;
      }.bind(this));
    },
    /**表格切到待确认视图（原有入口，保留） */
    loadPending() {
      this.pendingView = true;
      this.loading = true;
      this.loadErr = null;
      v2.pendingBills({ pageNo: 1, pageSize: 50 }).then(function (res) {
        this.list = res.list || [];
        this.page.count = res.count || 0;
        this.$message.info('待确认 ' + this.page.count + ' 条');
      }.bind(this)).catch(function (err) {
        this.loadErr = (err === 'cancel' || err === 'close') ? null : err;
        this.onError(err);
      }.bind(this)).then(function () { this.loading = false; }.bind(this));
    },
    onPageChange(p) {
      //待确认视图固定拉第 1 页，隐藏的分页条即使触发也不切回普通列表
      if (this.pendingView) { return; }
      this.page.pageNo = p;
      this.loadList();
    },
    /**标记已缴：后端 assertOwner(tenantId)，只有租客本人或管理员能操作 */
    canMark(row) {
      if (!row) { return false; }
      const statusOk = row.billStatus === 'UNPAID' || row.billStatus === 'OVERDUE';
      const meId = String(this.currentUser().id || '');
      return statusOk && (this.isAdminUser() || String(row.tenantId) === meId);
    },
    /**确认到账：后端 assertOwner(landlordId)，只有房东本人或管理员能操作 */
    canConfirm(row) {
      if (!row) { return false; }
      const meId = String(this.currentUser().id || '');
      return row.billStatus === 'MARKED' && (this.isAdminUser() || String(row.landlordId) === meId);
    },
    /**追加明细：房东/管理员，且账单还在待缴/逾期阶段 */
    canAddItem(row) {
      if (!row) { return false; }
      const statusOk = row.billStatus === 'UNPAID' || row.billStatus === 'OVERDUE';
      const meId = String(this.currentUser().id || '');
      const ownerOk = this.isAdminUser() || (row.landlordId && String(row.landlordId) === meId);
      return statusOk && ownerOk;
    },
    openDetail(id) {
      v2.billDetail(id).then(function (res) { this.detail = res; this.detailVisible = true; }.bind(this)).catch(this.onError);
    },
    /**AI 催缴话术：打开弹窗并立即生成（后端会拒绝已结清账单） */
    openAiScript(row) {
      this.aiScript = { bill: row, loading: false, error: '', result: null, adopted: false };
      this.aiScriptVisible = true;
      this.runAiScript();
    },
    runAiScript() {
      if (!this.aiScript.bill) { return; }
      this.aiScript.loading = true;
      this.aiScript.error = '';
      this.aiScript.adopted = false;
      const self = this;
      v2.collectionScript({ billId: this.aiScript.bill.id })
        .then(function (res) { self.aiScript.result = res; })
        .catch(function (err) {
          self.aiScript.result = null;
          self.aiScript.error = (err && err.message) || 'AI 话术生成失败';
        })
        .then(function () { self.aiScript.loading = false; });
    },
    /**人工采纳：确认话术已采用，才允许复制 */
    adoptAiScript(result) {
      if (!result || !(result.scripts || []).length) {
        this.$message.warning('AI 结果为空，无法采纳');
        return;
      }
      this.aiScript.adopted = true;
      this.$message.success('已确认采用，可复制话术联系租客');
    },
    copyAiScript() {
      const scripts = (this.aiScript.result && this.aiScript.result.scripts) || [];
      const text = scripts.map(function (s) { return '【' + s.tone + '】' + s.text; }).join('\n\n');
      if (!text) {
        this.$message.warning('暂无可复制的话术');
        return;
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () {
          this.$message.success('话术已复制');
        }.bind(this));
        return;
      }
      this.$message.info('当前浏览器不支持自动复制，请手动选择文本');
    },
    openGenerate() {
      this.genForm = { rentingId: '', period: '' };
      this.generateVisible = true;
    },
    openMark(row) {
      this.markForm = { id: row.id, yuan: fen2yuan(row.amountFen), channel: 'offline_wechat', voucherPic: '' };
      this.markVisible = true;
    },
    openItem(row) {
      this.itemForm = { id: row.id, itemType: 'WATER', yuan: '', remark: '' };
      this.itemVisible = true;
    },
    generate() {
      // [UI-18] rules 校验替代 toast 提示
      this.$refs.genForm.validate(valid => {
        if (!valid) return;
        this.doGenerate();
      });
    },
    doGenerate() {
      this.generating = true;
      v2.generateBill(this.genForm).then(function (res) {
        this.$message.success('账单已生成，应收 ¥ ' + fen2yuan(res.amountFen));
        this.generateVisible = false;
        this.loadList();
      }.bind(this)).catch(this.onError).then(function () { this.generating = false; }.bind(this));
    },
    submitItem() {
      // [UI-18] 先走 rules（必填+金额格式），再做金额换算校验
      this.$refs.itemForm.validate(valid => {
        if (valid) this.doSubmitItem();
      });
    },
    doSubmitItem() {
      let amountFen;
      try { amountFen = yuan2fen(this.itemForm.yuan); } catch (e) { this.$message.error(e.message); return; }
      if (amountFen <= 0) { this.$message.warning('明细金额必须大于 0'); return; }
      this.itemSaving = true;
      v2.addBillItem(this.itemForm.id, {
        itemType: this.itemForm.itemType,
        amountFen: amountFen,
        remark: this.itemForm.remark || null
      }).then(function (res) {
        this.$message.success('已追加，应收更新为 ¥ ' + fen2yuan(res.totalAmountFen));
        this.itemVisible = false;
        this.loadList();
        if (this.detailVisible && this.detail && this.detail.id === this.itemForm.id) {
          this.openDetail(this.itemForm.id);
        }
      }.bind(this)).catch(this.onError).then(function () { this.itemSaving = false; }.bind(this));
    },
    runScheduler() {
      this.schedulerRunning = true;
      const payload = { overdueLimit: this.schedulerForm.overdueLimit };
      if (this.schedulerForm.period) { payload.period = this.schedulerForm.period; }
      v2.runBillScheduler(payload).then(function (res) {
        this.schedulerResult = res;
        this.$message.success('执行完成：生成 ' + res.monthly.generated + ' 条，通知 ' + res.overdue.notified + ' 条');
        this.loadList();
      }.bind(this)).catch(this.onError).then(function () { this.schedulerRunning = false; }.bind(this));
    },
    markPaid() {
      let paidFen;
      try { paidFen = yuan2fen(this.markForm.yuan); } catch (e) { this.$message.error(e.message); return; }
      this.marking = true;
      v2.markPaid(this.markForm.id, {
        paidFen: paidFen, channel: this.markForm.channel, voucherPic: this.markForm.voucherPic || null
      }).then(function () {
        this.$message.success('已标记，等待房东确认到账');
        this.markVisible = false;
        this.loadList();
      }.bind(this)).catch(this.onError).then(function () { this.marking = false; }.bind(this));
    },
    confirm(id) {
      if (this.confirmingId) { return; }
      this.confirmingId = id;
      v2.confirmBill(id).then(function (res) {
        this.$message.success(res.idempotentHit ? '该账单已确认过（幂等返回）' : '已确认到账');
        this.loadList();
        if (this.isManagerUser()) { this.loadPendingQueue(); }
      }.bind(this)).catch(this.onError).then(function () {
        this.confirmingId = '';
      }.bind(this));
    },
    /**409（账单已存在/状态已变更）：onErr 已弹警告，这里重拉列表与队列 */
    reloadAfterConflict() {
      this.loadList();
      if (this.isManagerUser()) { this.loadPendingQueue(); }
    },
    statusLabel(s) { return enumLabel(this.statuses, s); },
    /**未知状态不能把后端原值直接当标签显示（例如数字 9） */
    statusKnown(s) { return hasEnum(this.statuses, s); },
    /**明细展示用全量类型（含月租 RENT），避免月租行显示成裸枚举 */
    itemTypeLabel(t) { return enumLabel(this.itemTypesAll, t); },
    channelLabel(c) { return enumLabel(this.channels, c); },
    /**凭证图沿用存量图片拼接规则：/images/ 走 baseUrl，其余走 picLocal */
    voucherUrl(url) {
      if (!url) { return ''; }
      if (/^http(s)?:\/\//.test(url)) { return url; }
      if (String(url).indexOf('/images/') === 0) { return base.baseUrl + url; }
      return base.picLocal + url;
    },
    /**
     * [FIX-id] 租客列优先显示后端补的姓名；老数据没 join 到姓名时才退回编号，
     * 且加「编号」前缀，避免 SEEDT4 这种库内主键被当成业务编号读。
     */
    tenantLabel(row) {
      if (!row) { return '—'; }
      if (row.tenantName) { return row.tenantName; }
      return row.tenantId ? '编号 ' + row.tenantId : '—';
    },
    tagType(s) {
      if (s === 'OVERDUE') return 'danger';
      if (s === 'PAID') return 'success';
      if (s === 'MARKED') return 'warning';
      return '';
    },
    onError: function (err) { onErr(this, err, 'bill'); }
  }
};
</script>

<style scoped>
.v2-page { padding: 0; }
/* [docs65-2.0.0] 本地 .page-head / .page-title / .page-sub / .page-actions 已删除：
   页头改用 PageHeader 组件，样式统一由 App.vue 全局类 + ui.css 提供。
   （PageHeader 的根节点会带上父组件的 scopeId，本地同名规则会盖掉全局的间距与字号，
   正是「25 个页头各写一份」的来源。） */
.role-alert {
  margin-bottom: var(--space-3);
}
/* 待确认队列：浅橙警示边框 + 浅底（设计文档 3.6）。
   [docs65-2.0.0] 原来用 --color-warning（高饱和橙）做整卡边框、底色是 8% 透明橙，
   和状态标签用的 --state-warning-* 浅色系不是同一套；改成 --state-warning-border / -bg 后，
   与 StatusBadge、el-alert 的警示色一致，一屏里也不会出现第二种橙。 */
.pending-card {
  margin-bottom: var(--space-4);
  border: 1px solid var(--state-warning-border);
  background: var(--state-warning-bg);
}
.pending-head {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.pending-title {
  font-size: var(--font-h2);
  font-weight: 600;
  color: var(--text-primary);
}
/* [FIX-queue] 固定列宽的栅格：表头与数据行共用同一套列，扫读时不再靠相对位置猜字段 */
.queue-row {
  display: grid;
  grid-template-columns: 88px minmax(140px, 1fr) 96px 112px 56px auto;
  align-items: center;
  gap: var(--space-3);
  min-height: 48px;
  padding: var(--space-2) 0;
  border-bottom: 1px dashed var(--border-base);
}
.queue-row:last-child {
  border-bottom: none;
}
.queue-row--head {
  min-height: 32px;
  font-size: var(--font-caption);
  color: var(--text-secondary);
  border-bottom: 1px solid var(--border-base);
}
.q-period {
  font-weight: 600;
  color: var(--text-primary);
}
.q-house,
.q-tenant {
  color: var(--text-secondary);
  font-size: var(--font-body);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.q-amount {
  font-weight: 600;
  color: var(--text-primary);
  text-align: right;
}
.q-voucher {
  text-align: center;
  min-width: 0;
}
.q-action {
  justify-self: end;
}
.voucher-thumb {
  width: 36px;
  height: 36px;
  border-radius: var(--radius-tag);
  display: block;
  margin: 0 auto;
}
/* 凭证图加载失败：只留一个 36px 的感叹号占位，绝不撑高这一行 */
.voucher-thumb--error {
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  border: 1px dashed var(--border-base);
  background: var(--bg-subtle, #f5f7fa);
  color: var(--text-muted);
  font-size: var(--font-caption);
  line-height: 1;
  overflow: hidden;
  white-space: nowrap;
}
@media (max-width: 1100px) {
  /* 1024 下先把「房源」列压缩，避免按钮换行把行高撑开 */
  .queue-row {
    grid-template-columns: 78px minmax(90px, 1fr) 80px 96px 44px auto;
    gap: var(--space-2);
  }
}
.list-card {
  border-color: var(--border-light);
}
/* AI 催缴话术弹窗 */
.ai-script-tip {
  font-size: var(--font-caption);
  color: var(--text-muted);
  margin-bottom: var(--space-3);
}
.ai-script-item {
  padding: var(--space-2) 0;
  border-bottom: 1px dashed var(--border-light);
}
.ai-script-tone {
  font-size: var(--font-caption);
  color: var(--brand-primary);
  margin-bottom: 4px;
}
.ai-script-text {
  line-height: 1.7;
  color: var(--text-secondary);
}
.filter-bar {
  margin-bottom: var(--space-2);
}
.muted {
  font-size: var(--font-caption);
  color: var(--text-muted);
}
.detail-voucher {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin-bottom: var(--space-2);
}
.sum-check {
  margin: var(--space-2) 0 0;
}
.sched-result {
  background: var(--bg-page);
  border-radius: var(--radius-tag);
  padding: var(--space-3);
  font-size: var(--font-body);
  line-height: 1.8;
}
.sched-fail {
  color: var(--color-danger);
  word-break: break-all;
}
</style>
