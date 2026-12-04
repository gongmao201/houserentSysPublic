<template>
  <div class="v2-page">
    <el-form :inline="true" size="small">
      <el-form-item label="账期"><el-input v-model="period" clearable placeholder="YYYY-MM" style="width: 130px"></el-input></el-form-item>
      <el-form-item label="状态">
        <el-select v-model="status" clearable placeholder="全部" style="width: 140px">
          <el-option v-for="s in statuses" :label="s.label" :value="s.value" :key="s.value"></el-option>
        </el-select>
      </el-form-item>
      <el-button type="primary" size="small" :loading="loading" @click="search">查询</el-button>
      <el-button size="small" v-if="isManagerUser()" @click="openGenerate">生成账单</el-button>
      <el-button size="small" @click="loadPending">待确认队列</el-button>
      <el-button size="small" type="warning" v-if="isAdminUser()" @click="schedulerVisible = true">手动月结</el-button>
    </el-form>

    <el-alert
      v-if="roleOf() === 0"
      type="info"
      :closable="false"
      show-icon
      title="租客视角：线下转账后点「标记已缴」，等待房东确认到账"
      style="margin-bottom: 10px"
    ></el-alert>

    <el-table :data="list" border size="small" style="width: 100%">
      <el-table-column prop="period" label="账期" width="100"></el-table-column>
      <el-table-column prop="houseTitle" label="房源" show-overflow-tooltip></el-table-column>
      <el-table-column label="应收(元)" width="120">
        <template slot-scope="scope">¥ {{ fen2yuan(scope.row.amountFen) }}</template>
      </el-table-column>
      <el-table-column label="已收(元)" width="120">
        <template slot-scope="scope">¥ {{ fen2yuan(scope.row.paidFen) }}</template>
      </el-table-column>
      <el-table-column label="状态" width="120">
        <template slot-scope="scope"><el-tag :type="tagType(scope.row.billStatus)">{{ statusLabel(scope.row.billStatus) }}</el-tag></template>
      </el-table-column>
      <el-table-column prop="payableDate" label="应缴日" width="120"></el-table-column>
      <el-table-column label="操作" width="320">
        <template slot-scope="scope">
          <el-button size="mini" @click="openDetail(scope.row.id)">明细</el-button>
          <el-button size="mini" v-if="canAddItem(scope.row)" @click="openItem(scope.row)">追加明细</el-button>
          <el-button size="mini" type="warning" v-if="canMark(scope.row)" @click="openMark(scope.row)">标记已缴</el-button>
          <el-button size="mini" type="success" v-if="canConfirm(scope.row)" @click="confirm(scope.row.id)">确认到账</el-button>
        </template>
      </el-table-column>
    </el-table>

    <el-pagination v-if="!pendingView" style="margin-top: 12px" background layout="total, prev, pager, next"
                   :total="page.count" :page-size="page.pageSize" :current-page="page.pageNo"
                   @current-change="onPageChange"></el-pagination>
    <el-empty v-if="!loading && list.length === 0" description="暂无账单"></el-empty>

    <el-dialog title="账单明细" :visible.sync="detailVisible" width="600px">
      <div v-if="detail">
        <p><b>账期：</b>{{ detail.period }}　<b>状态：</b>{{ statusLabel(detail.billStatus) }}</p>
        <p><b>应收：</b>¥ {{ fen2yuan(detail.amountFen) }}　<b>已收：</b>¥ {{ fen2yuan(detail.paidFen) }}</p>
        <p><b>应缴日：</b>{{ detail.payableDate || '—' }}　<b>确认时间：</b>{{ detail.confirmAt || '—' }}</p>
        <p v-if="detail.channel"><b>缴费渠道：</b>{{ channelLabel(detail.channel) }}
          <span v-if="detail.voucherPic">　<b>凭证：</b>{{ detail.voucherPic }}</span>
        </p>
        <el-table :data="detail.items || []" size="mini" border>
          <el-table-column label="项目" width="140">
            <template slot-scope="s">{{ itemTypeLabel(s.row.itemType) }}</template>
          </el-table-column>
          <el-table-column label="金额(元)"><template slot-scope="s">¥ {{ fen2yuan(s.row.amountFen) }}</template></el-table-column>
          <el-table-column prop="remark" label="备注"></el-table-column>
        </el-table>
      </div>
      <div slot="footer">
        <el-button size="small" v-if="detail && canAddItem(detail)" @click="openItem(detail)">追加明细</el-button>
        <el-button size="small" @click="detailVisible = false">关闭</el-button>
      </div>
    </el-dialog>

    <el-dialog title="生成账单" :visible.sync="generateVisible" width="440px">
      <el-form :model="genForm" label-width="100px" size="small">
        <el-form-item label="租约 ID"><el-input v-model="genForm.rentingId"></el-input></el-form-item>
        <el-form-item label="账期"><el-input v-model="genForm.period" placeholder="2026-11"></el-input></el-form-item>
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
      <el-form :model="itemForm" label-width="110px" size="small">
        <el-form-item label="账单 ID"><span>{{ itemForm.id }}</span></el-form-item>
        <el-form-item label="费用类型">
          <el-select v-model="itemForm.itemType">
            <el-option v-for="t in itemTypes" :key="t.value" :label="t.label" :value="t.value"></el-option>
          </el-select>
        </el-form-item>
        <el-form-item label="金额(元)"><el-input v-model="itemForm.yuan" placeholder="例如 120.50"></el-input></el-form-item>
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
            <el-option label="线下微信" value="offline_wechat"></el-option>
            <el-option label="线下支付宝" value="offline_alipay"></el-option>
            <el-option label="线下现金" value="offline_cash"></el-option>
          </el-select>
        </el-form-item>
        <el-form-item label="凭证路径"><el-input v-model="markForm.voucherPic" placeholder="/images/xxx.jpg"></el-input></el-form-item>
      </el-form>
      <div slot="footer"><el-button @click="markVisible = false">取消</el-button><el-button type="primary" :loading="marking" @click="markPaid">提交</el-button></div>
    </el-dialog>
  </div>
</template>

<script>
import { v2, fen2yuan, yuan2fen } from '../../network/v2';
import { onErr, enumLabel, fetchList } from './common';

export default {
  name: 'BillManage',
  data() {
    return {
      loading: false,
      generating: false,
      marking: false,
      itemSaving: false,
      schedulerRunning: false,
      pendingView: false,
      period: '',
      status: '',
      list: [],
      page: { pageNo: 1, pageSize: 10, count: 0 },
      statuses: [
        { value: 'UNPAID', label: '待缴' }, { value: 'MARKED', label: '租客已标记' },
        { value: 'PAID', label: '已到账' }, { value: 'OVERDUE', label: '逾期' }
      ],
      itemTypes: [
        { value: 'WATER', label: '水费' }, { value: 'ELECTRIC', label: '电费' },
        { value: 'PROPERTY', label: '物业费' }, { value: 'OTHER', label: '其他' }
      ],
      channels: [
        { value: 'offline_wechat', label: '线下微信' },
        { value: 'offline_alipay', label: '线下支付宝' },
        { value: 'offline_cash', label: '线下现金' }
      ],
      detailVisible: false, detail: null,
      generateVisible: false, genForm: { rentingId: '', period: '' },
      itemVisible: false, itemForm: { id: '', itemType: 'WATER', yuan: '', remark: '' },
      schedulerVisible: false, schedulerResult: null,
      schedulerForm: { period: '', overdueLimit: 200 },
      markVisible: false, markForm: { id: '', yuan: '', channel: 'offline_wechat', voucherPic: '' }
    };
  },
  mounted() { this.loadList(); },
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
    },
    loadList() {
      this.pendingView = false;
      const params = { pageNo: this.page.pageNo, pageSize: this.page.pageSize };
      if (this.period) { params.period = this.period; }
      if (this.status) { params.status = this.status; }
      fetchList(this, v2.myBills, params);
    },
    loadPending() {
      this.pendingView = true;
      this.loading = true;
      v2.pendingBills({ pageNo: 1, pageSize: 50 }).then(function (res) {
        this.list = res.list || [];
        this.page.count = res.count || 0;
        this.$message.info('待确认 ' + this.page.count + ' 条');
      }.bind(this)).catch(this.onError).then(function () { this.loading = false; }.bind(this));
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
      if (!this.genForm.rentingId || !this.genForm.period) { this.$message.warning('租约 ID 与账期必填'); return; }
      this.generating = true;
      v2.generateBill(this.genForm).then(function (res) {
        this.$message.success('账单已生成，应收 ¥ ' + fen2yuan(res.amountFen));
        this.generateVisible = false;
        this.loadList();
      }.bind(this)).catch(this.onError).then(function () { this.generating = false; }.bind(this));
    },
    submitItem() {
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
      v2.confirmBill(id).then(function (res) {
        this.$message.success(res.idempotentHit ? '该账单已确认过（幂等返回）' : '已确认到账');
        this.loadList();
      }.bind(this)).catch(this.onError);
    },
    statusLabel(s) { return enumLabel(this.statuses, s); },
    itemTypeLabel(t) { return enumLabel(this.itemTypes, t); },
    channelLabel(c) { return enumLabel(this.channels, c); },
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
.v2-page { padding: 12px; }
.sched-result { background: #f5f7fa; border-radius: 4px; padding: 10px; font-size: 13px; line-height: 1.8; }
.sched-fail { color: #f56c6c; word-break: break-all; }
</style>
