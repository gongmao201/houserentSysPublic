<template>
  <div class="v2-page fund-manage">
    <div class="page-head">
      <div>
        <div class="page-title">押金与支付</div>
        <div class="page-sub">平台代管押金 · Mock 支付走真实回调 · 电子签仅演示</div>
      </div>
      <el-tag size="small" type="warning">演示环境 · 未接真实商户号/CA</el-tag>
    </div>

    <el-alert
      type="warning"
      :closable="false"
      show-icon
      title="押金由平台代管；当前支付与电子签均为 Mock，不具备真实支付/法律效力。生产必须关闭 Mock。"
      class="guard-alert"
    ></el-alert>

    <el-tabs v-model="activeTab" type="border-card">
      <!-- 押金账本 -->
      <el-tab-pane label="押金账本" name="ledger">
        <div class="toolbar">
          <el-input v-model="leaseId" placeholder="租约 ID，如 SEEDG026" style="width: 240px" size="small"></el-input>
          <el-button type="primary" size="small" :loading="loading.ledger" @click="loadLedger">查询/创建账本</el-button>
          <span class="muted">租客看自己的账本，房东看名下租约，管理员可查全部</span>
        </div>

        <div v-if="ledger" class="ledger-box">
          <div class="kpi-grid">
            <div class="kpi"><div class="kpi-num">¥{{ fen2yuan(ledger.amountFen) }}</div><div class="kpi-label">应收押金</div></div>
            <div class="kpi"><div class="kpi-num">¥{{ fen2yuan(ledger.receivedFen) }}</div><div class="kpi-label">已收</div></div>
            <div class="kpi"><div class="kpi-num">¥{{ fen2yuan(ledger.deductedFen) }}</div><div class="kpi-label">已扣</div></div>
            <div class="kpi"><div class="kpi-num">¥{{ fen2yuan(ledger.refundedFen) }}</div><div class="kpi-label">已退</div></div>
            <div class="kpi"><div class="kpi-num">¥{{ fen2yuan(ledger.availableFen) }}</div><div class="kpi-label">可退</div></div>
          </div>
          <div class="status-row">
            <el-tag size="small">{{ ledger.status }}</el-tag>
            <span class="muted">托管方：{{ ledger.custodian }} · 账本 ID：{{ ledger.id }} · 租约：{{ ledger.leaseId }}</span>
          </div>

          <div class="action-row">
            <el-button size="small" type="warning" plain @click="deductionDialog = true">房东发起扣款</el-button>
            <el-button size="small" type="danger" plain :disabled="ledger.availableFen <= 0" @click="settle">管理员结算</el-button>
            <el-button size="small" @click="mockRefund">模拟退款</el-button>
            <el-button size="small" type="primary" plain :disabled="ledger.receivedFen >= ledger.amountFen" @click="createDepositOrder">生成押金支付订单</el-button>
          </div>

          <div class="sub-title">押金流水</div>
          <el-table :data="ledger.transactions || []" size="mini" border>
            <el-table-column prop="direction" label="方向" width="70"></el-table-column>
            <el-table-column prop="bizType" label="业务" width="100"></el-table-column>
            <el-table-column label="金额(元)" width="110">
              <template slot-scope="scope">¥{{ fen2yuan(scope.row.amountFen) }}</template>
            </el-table-column>
            <el-table-column prop="remark" label="备注" min-width="160"></el-table-column>
            <el-table-column prop="createTime" label="时间" width="170"></el-table-column>
          </el-table>

          <div class="sub-title">扣款申请</div>
          <el-table :data="ledger.deductions || []" size="mini" border>
            <el-table-column prop="reasonType" label="类型" width="100"></el-table-column>
            <el-table-column label="金额(元)" width="110">
              <template slot-scope="scope">¥{{ fen2yuan(scope.row.amountFen) }}</template>
            </el-table-column>
            <el-table-column prop="reason" label="原因" min-width="180"></el-table-column>
            <el-table-column prop="status" label="状态" width="100"></el-table-column>
            <el-table-column label="操作" width="150">
              <template slot-scope="scope">
                <template v-if="scope.row.status === 'PENDING'">
                  <el-button size="mini" type="success" @click="confirmDeduction(scope.row.id, 'CONFIRM')">确认</el-button>
                  <el-button size="mini" type="text" @click="confirmDeduction(scope.row.id, 'REJECT')">拒绝</el-button>
                </template>
                <span v-else class="muted">已处理</span>
              </template>
            </el-table-column>
          </el-table>
        </div>

        <el-dialog title="房东发起扣款" :visible.sync="deductionDialog" width="460px">
          <!-- [UI-18] rules 校验，错误定位到字段 -->
          <el-form ref="deductionForm" :model="deduction" :rules="deductionRules" size="small" label-width="90px">
            <el-form-item label="金额(元)" prop="amountYuan"><el-input v-model="deduction.amountYuan" placeholder="如 200.00"></el-input></el-form-item>
            <el-form-item label="类型" prop="reasonType">
              <el-select v-model="deduction.reasonType" style="width: 100%">
                <el-option label="人为损坏" value="DAMAGE"></el-option>
                <el-option label="欠费" value="ARREARS"></el-option>
                <el-option label="清洁费" value="CLEANING"></el-option>
                <el-option label="其他" value="OTHER"></el-option>
              </el-select>
            </el-form-item>
            <el-form-item label="原因" prop="reason"><el-input v-model="deduction.reason" type="textarea" :rows="3"></el-input></el-form-item>
          </el-form>
          <span slot="footer">
            <el-button size="small" @click="deductionDialog = false">取消</el-button>
            <el-button size="small" type="primary" :loading="loading.deduction" @click="createDeduction">提交（需租客确认）</el-button>
          </span>
        </el-dialog>
      </el-tab-pane>

      <!-- 支付订单 -->
      <el-tab-pane label="支付订单" name="payment">
        <div class="toolbar">
          <el-select v-model="orderForm.bizType" size="small" style="width: 120px">
            <el-option label="押金" value="DEPOSIT"></el-option>
            <el-option label="账单" value="BILL"></el-option>
          </el-select>
          <el-input v-model="orderForm.bizId" placeholder="押金填租约 ID；账单填账单 ID" style="width: 300px" size="small"></el-input>
          <el-button type="primary" size="small" :loading="loading.order" @click="createOrder">创建订单</el-button>
          <el-button size="small" @click="loadOrders">刷新订单</el-button>
        </div>

        <div v-if="currentOrder" class="order-box">
          <div class="order-line">
            <span>订单号：{{ currentOrder.outTradeNo }}</span>
            <el-tag size="mini">{{ currentOrder.status }}</el-tag>
            <span class="amount">¥{{ fen2yuan(currentOrder.amountFen) }}</span>
          </div>
          <div class="order-actions">
            <el-button size="small" type="success" :loading="loading.pay" :disabled="currentOrder.status !== 'CREATED' || !currentOrder.mockToken" @click="payCurrent">模拟支付（走签名回调）</el-button>
            <el-button size="small" type="danger" plain :loading="loading.refund" :disabled="currentOrder.status !== 'PAID'" @click="refundCurrent">退款</el-button>
            <span class="muted">Mock token 仅演示用，过期时间 {{ currentOrder.expireAt }}</span>
          </div>
          <div v-if="currentOrder.notice" class="notice">{{ currentOrder.notice }}</div>
        </div>

        <el-table :data="orders" size="mini" border style="margin-top: 12px">
          <el-table-column prop="outTradeNo" label="订单号" min-width="190"></el-table-column>
          <el-table-column prop="bizType" label="业务" width="90"></el-table-column>
          <el-table-column prop="bizId" label="业务 ID" width="150"></el-table-column>
          <el-table-column label="金额(元)" width="110">
            <template slot-scope="scope">¥{{ fen2yuan(scope.row.amountFen) }}</template>
          </el-table-column>
          <el-table-column prop="channel" label="渠道" width="90"></el-table-column>
          <el-table-column prop="status" label="状态" width="100"></el-table-column>
          <el-table-column prop="createTime" label="创建时间" width="170"></el-table-column>
          <el-table-column label="操作" width="90">
            <template slot-scope="scope">
              <el-button size="mini" type="text" @click="selectOrder(scope.row)">查看</el-button>
            </template>
          </el-table-column>
        </el-table>
      </el-tab-pane>

      <!-- 电子签 -->
      <el-tab-pane label="电子签" name="esign">
        <div class="toolbar">
          <el-input v-model="esign.leaseId" placeholder="租约 ID，如 SEEDG026" style="width: 220px" size="small"></el-input>
          <el-input v-model="esign.contractId" placeholder="合同编号（可选）" style="width: 220px" size="small"></el-input>
          <el-button type="primary" size="small" :loading="loading.esign" @click="createEsign">发起模拟签署</el-button>
        </div>

        <div v-if="esignTask" class="order-box">
          <div class="order-line">
            <span>任务号：{{ esignTask.taskNo }}</span>
            <el-tag size="mini">{{ esignTask.status }}</el-tag>
          </div>
          <div class="order-actions">
            <el-button size="small" type="success" :loading="loading.sign" :disabled="esignTask.status === 'SIGNED'" @click="signEsign">模拟签署</el-button>
            <el-button size="small" @click="queryEsign">刷新状态</el-button>
            <span class="muted">任务 ID：{{ esignTask.id }}</span>
          </div>
          <div v-if="esignTask.signedPdfUrl" class="notice">签署文件：{{ esignTask.signedPdfUrl }}</div>
          <div class="notice">{{ esignTask.notice || '模拟电子签，不具备法律效力' }}</div>
        </div>
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<script>
import { v2, fen2yuan, yuan2fen } from '../../network/v2';
import { onErr } from './common';

export default {
  name: 'FundManage',
  data() {
    return {
      activeTab: 'ledger',
      leaseId: 'SEEDG026',
      ledger: null,
      loading: { ledger: false, deduction: false, order: false, esign: false, pay: false, refund: false, sign: false },
      deductionDialog: false,
      deduction: { amountYuan: '200.00', reasonType: 'DAMAGE', reason: '主卧墙面人为破损修补' },
      // [UI-18] 扣款表单校验
      deductionRules: {
        amountYuan: [
          { required: true, message: '请输入扣款金额', trigger: 'blur' },
          { pattern: /^\d+(\.\d{1,2})?$/, message: '金额格式：数字，最多两位小数', trigger: 'blur' }
        ],
        reason: [{ required: true, message: '请填写扣款原因，租客确认时可见', trigger: 'blur' }]
      },
      orderForm: { bizType: 'DEPOSIT', bizId: 'SEEDG026' },
      currentOrder: null,
      orders: [],
      esign: { leaseId: 'SEEDG026', contractId: 'HT-2026-026' },
      esignTask: null
    };
  },
  methods: {
    fen2yuan: fen2yuan,
    loadLedger() {
      if (!this.leaseId) { this.$message.warning('请填写租约 ID'); return; }
      this.loading.ledger = true;
      v2.depositLedger(this.leaseId)
        .then(function (res) { this.ledger = res; }.bind(this))
        .catch(function (err) { onErr(this, err, 'fund-ledger'); }.bind(this))
        .then(function () { this.loading.ledger = false; }.bind(this));
    },
    createDeduction() {
      if (!this.ledger) { return; }
      // [UI-18] rules 校验通过后再换算提交
      this.$refs.deductionForm.validate(valid => {
        if (valid) this.doCreateDeduction();
      });
    },
    doCreateDeduction() {
      let amountFen;
      try { amountFen = yuan2fen(this.deduction.amountYuan); }
      catch (e) { this.$message.error(e.message); return; }
      if (amountFen <= 0) { this.$message.warning('扣款金额必须大于 0'); return; }
      this.loading.deduction = true;
      v2.createDeduction(this.ledger.id, {
        amountFen: amountFen,
        reasonType: this.deduction.reasonType,
        reason: this.deduction.reason
      }).then(function () {
        this.$message.success('扣款已提交，等待租客确认');
        this.deductionDialog = false;
        this.loadLedger();
      }.bind(this)).catch(function (err) { onErr(this, err, 'fund-deduction'); }.bind(this))
        .then(function () { this.loading.deduction = false; }.bind(this));
    },
    confirmDeduction(id, decision) {
      v2.confirmDeduction(id, decision)
        .then(function () {
          this.$message.success(decision === 'CONFIRM' ? '已确认扣款' : '已拒绝扣款');
          this.loadLedger();
        }.bind(this))
        .catch(function (err) { onErr(this, err, 'fund-confirm'); }.bind(this));
    },
    settle() {
      this.$confirm('结算后账本进入 REFUNDED，剩余可退金额将全额退出。确认？', '管理员结算', { type: 'warning' })
        .then(function () {
          return v2.settleDeposit(this.ledger.id, { remark: '演示结算' });
        }.bind(this))
        .then(function (res) {
          this.$message.success('结算完成，退款 ¥' + fen2yuan(res.refundedFen || 0));
          this.loadLedger();
        }.bind(this))
        .catch(function (err) { if (err !== 'cancel') { onErr(this, err, 'fund-settle'); } }.bind(this));
    },
    mockRefund() {
      this.$confirm('模拟退款只写押金流水，不调用真实微信支付。确认？', '模拟退款', { type: 'warning' })
        .then(function () { return v2.mockRefundDeposit(this.ledger.id, {}); }.bind(this))
        .then(function () { this.$message.success('模拟退款完成'); this.loadLedger(); }.bind(this))
        .catch(function (err) { if (err !== 'cancel') { onErr(this, err, 'fund-refund'); } }.bind(this));
    },
    createDepositOrder() {
      this.orderForm.bizType = 'DEPOSIT';
      this.orderForm.bizId = this.leaseId;
      this.createOrder();
    },
    createOrder() {
      if (!this.orderForm.bizId) { this.$message.warning('请填写业务 ID'); return; }
      this.loading.order = true;
      v2.createPaymentOrder({ bizType: this.orderForm.bizType, bizId: this.orderForm.bizId, channel: 'MOCK' })
        .then(function (res) {
          this.currentOrder = res;
          if (res.alreadyPaid) { this.$message.info('该业务已支付，无需重复支付'); }
          this.loadOrders();
        }.bind(this))
        .catch(function (err) { onErr(this, err, 'fund-order'); }.bind(this))
        .then(function () { this.loading.order = false; }.bind(this));
    },
    loadOrders() {
      v2.paymentOrders({ pageNo: 1, pageSize: 20 })
        .then(function (res) { this.orders = res.list || []; }.bind(this))
        .catch(function (err) { onErr(this, err, 'fund-orders'); }.bind(this));
    },
    selectOrder(row) { this.currentOrder = row; },
    payCurrent() {
      if (!this.currentOrder || this.loading.pay) { return; }
      // [UI-18] 提交类动作防连点：请求在途时按钮置灰
      this.loading.pay = true;
      v2.mockPay({ outTradeNo: this.currentOrder.outTradeNo, token: this.currentOrder.mockToken })
        .then(function (res) {
          this.$message.success(res.duplicated ? '重复回调已幂等处理' : '模拟支付成功，回调已入账');
          this.currentOrder = Object.assign({}, this.currentOrder, res);
          this.loadOrders();
          if (this.ledger) { this.loadLedger(); }
        }.bind(this))
        .catch(function (err) { onErr(this, err, 'fund-pay'); }.bind(this))
        .then(function () { this.loading.pay = false; }.bind(this));
    },
    refundCurrent() {
      if (this.loading.refund) { return; }
      this.loading.refund = true;
      this.$confirm('仅押金订单支持在线全额退款，确认？', '退款', { type: 'warning' })
        .then(function () { return v2.refundPayment(this.currentOrder.id, { reason: '演示退款' }); }.bind(this))
        .then(function (res) {
          this.$message.success('退款成功，退款单号 ' + res.refundNo);
          this.currentOrder = Object.assign({}, this.currentOrder, { status: 'REFUNDED' });
          this.loadOrders();
          if (this.ledger) { this.loadLedger(); }
        }.bind(this))
        .catch(function (err) { if (err !== 'cancel') { onErr(this, err, 'fund-refund'); } }.bind(this))
        .then(function () { this.loading.refund = false; }.bind(this));
    },
    createEsign() {
      if (!this.esign.leaseId) { this.$message.warning('请填写租约 ID'); return; }
      this.loading.esign = true;
      v2.createESign({ leaseId: this.esign.leaseId, contractId: this.esign.contractId || null })
        .then(function (res) { this.esignTask = res; this.$message.success('电子签任务已创建'); }.bind(this))
        .catch(function (err) { onErr(this, err, 'fund-esign'); }.bind(this))
        .then(function () { this.loading.esign = false; }.bind(this));
    },
    signEsign() {
      if (!this.esignTask || this.loading.sign) { return; }
      this.loading.sign = true;
      v2.mockSignESign({ taskId: this.esignTask.id })
        .then(function (res) { this.esignTask = res; this.$message.success('模拟签署完成（不具备法律效力）'); }.bind(this))
        .catch(function (err) { onErr(this, err, 'fund-sign'); }.bind(this))
        .then(function () { this.loading.sign = false; }.bind(this));
    },
    queryEsign() {
      if (!this.esignTask) { return; }
      v2.getESign(this.esignTask.id)
        .then(function (res) { this.esignTask = res; }.bind(this))
        .catch(function (err) { onErr(this, err, 'fund-esign-query'); }.bind(this));
    }
  },
  mounted() {
    this.loadLedger();
    this.loadOrders();
  }
};
</script>

<style scoped>
.fund-manage { padding: 0; }
.page-head { display: flex; align-items: flex-start; justify-content: space-between; margin-bottom: var(--space-3); }
.page-title { font-size: var(--font-h1); font-weight: 700; color: var(--text-primary); }
.page-sub { margin-top: var(--space-1); font-size: var(--font-caption); color: var(--text-muted); }
.guard-alert { margin-bottom: var(--space-3); }
.toolbar { display: flex; align-items: center; gap: var(--space-2); margin-bottom: var(--space-3); flex-wrap: wrap; }
.ledger-box, .order-box {
  padding: var(--space-3);
  background: var(--bg-card);
  border: 1px solid var(--border-light);
  border-radius: var(--radius-md);
  margin-bottom: var(--space-3);
}
.kpi-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: var(--space-2); }
.kpi { padding: var(--space-2); background: var(--bg-page); border-radius: var(--radius-sm); text-align: center; }
.kpi-num { font-size: var(--font-xl); font-weight: 700; color: var(--brand-primary); font-variant-numeric: tabular-nums; }
.kpi-label { font-size: var(--font-caption); color: var(--text-muted); margin-top: 2px; }
.status-row, .action-row, .order-actions { display: flex; align-items: center; gap: var(--space-2); margin-top: var(--space-3); flex-wrap: wrap; }
.sub-title { margin: var(--space-4) 0 var(--space-2); font-weight: 600; color: var(--text-primary); }
.order-line { display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; }
.amount { font-size: var(--font-xl); font-weight: 700; color: var(--color-danger); }
.muted { font-size: var(--font-caption); color: var(--text-muted); }
.notice { margin-top: var(--space-2); font-size: var(--font-caption); color: var(--text-muted); }
</style>
