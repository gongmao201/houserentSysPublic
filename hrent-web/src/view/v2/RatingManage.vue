<template>
  <div class="v2-page">
    <el-form :inline="true" size="small">
      <el-form-item label="评价对象">
        <el-select v-model="targetType" style="width: 120px">
          <el-option label="房源" value="HOUSE"></el-option>
          <el-option label="房东" value="LANDLORD"></el-option>
        </el-select>
      </el-form-item>
      <el-form-item label="对象 ID">
        <el-input v-model="targetId" clearable placeholder="房源 ID / 房东 ID"></el-input>
      </el-form-item>
      <el-button type="primary" size="small" :loading="loading" @click="loadSummary">查询评分</el-button>
      <el-button size="small" v-if="targetType === 'HOUSE'" @click="loadAuditDetail">核验记录</el-button>
    </el-form>

    <el-row :gutter="12" v-if="summary">
      <el-col :span="6"><el-card><div class="metric-label">平台核验分</div><div class="metric-value">{{ show(summary.officialScore) }}</div></el-card></el-col>
      <el-col :span="6"><el-card><div class="metric-label">用户均分</div><div class="metric-value">{{ show(summary.userScore) }}</div></el-card></el-col>
      <el-col :span="6"><el-card><div class="metric-label">展示分</div><div class="metric-value">{{ show(summary.displayScore) }}</div></el-card></el-col>
      <el-col :span="6"><el-card><div class="metric-label">有效评价数</div><div class="metric-value">{{ summary.reviewCount || 0 }}</div></el-card></el-col>
    </el-row>
    <div style="margin: 10px 0">
      <el-tag v-if="summary && summary.isNew" type="success">新上（评价不足 3 条，不展示低分）</el-tag>
      <span v-if="summary && summary.dimensions">维度：{{ formatDimensions(summary.dimensions) }}</span>
    </div>

    <el-table :data="reviews" border size="small" style="width: 100%">
      <el-table-column prop="userName" label="用户" width="100"></el-table-column>
      <el-table-column prop="score" label="评分" width="80"></el-table-column>
      <el-table-column prop="content" label="内容" show-overflow-tooltip></el-table-column>
      <el-table-column prop="reply" label="房东回复" show-overflow-tooltip></el-table-column>
      <el-table-column prop="createdAt" label="时间" width="180"></el-table-column>
    </el-table>
    <el-empty v-if="!loading && reviews.length === 0" description="暂无评价"></el-empty>

    <el-tabs style="margin-top: 18px">
      <el-tab-pane label="提交评价">
        <el-form :model="reviewForm" label-width="100px" size="small" style="max-width: 620px">
          <el-form-item label="租约 ID"><el-input v-model="reviewForm.leaseId" placeholder="需已退租且 30 天内"></el-input></el-form-item>
          <el-form-item label="对象类型">
            <el-select v-model="reviewForm.targetType"><el-option label="房源" value="HOUSE"></el-option><el-option label="房东" value="LANDLORD"></el-option></el-select>
          </el-form-item>
          <el-form-item label="对象 ID"><el-input v-model="reviewForm.targetId"></el-input></el-form-item>
          <el-form-item label="评分"><el-input-number v-model="reviewForm.score" :min="1" :max="5" :step="0.5"></el-input-number></el-form-item>
          <el-form-item label="评价内容"><el-input type="textarea" v-model="reviewForm.content" :maxlength="500"></el-input></el-form-item>
          <el-form-item><el-button type="primary" :loading="submitting" @click="submitReview">提交</el-button></el-form-item>
        </el-form>
      </el-tab-pane>

      <el-tab-pane label="回复 / 申诉">
        <el-alert
          type="info"
          :closable="false"
          show-icon
          title="仅房源所属房东或管理员可回复/申诉（后端按评价对象归属校验）；每条评价只能回复一次"
          style="margin-bottom: 10px"
        ></el-alert>
        <el-form :inline="true" size="small">
          <el-form-item label="评价 ID"><el-input v-model="reviewId"></el-input></el-form-item>
          <el-form-item label="内容"><el-input v-model="opContent"></el-input></el-form-item>
          <el-button @click="reply">房东回复</el-button>
          <el-button type="warning" @click="appeal">发起申诉</el-button>
        </el-form>
      </el-tab-pane>

      <el-tab-pane v-if="isAdminUser()" label="平台核验（管理员）">
        <el-form :inline="true" size="small">
          <el-form-item label="房源 ID"><el-input v-model="auditHouseId"></el-input></el-form-item>
        </el-form>
        <el-checkbox-group v-model="auditChecked">
          <el-checkbox v-for="k in auditKeys" :label="k" :key="k">{{ auditLabels[k] }}</el-checkbox>
        </el-checkbox-group>
        <div style="margin-top: 12px"><el-button type="primary" size="small" @click="submitAudit">提交核验</el-button></div>
      </el-tab-pane>
    </el-tabs>

    <el-dialog title="平台核验记录" :visible.sync="auditDetailVisible" width="560px">
      <div v-if="auditDetail">
        <p><b>房源 ID：</b>{{ auditDetail.houseId }}　
           <b>房源状态：</b>{{ houseStateLabel(auditDetail.houseState) }}</p>
        <p><b>是否已核验：</b>{{ auditDetail.audited ? '是' : '否' }}　
           <b>核验分：</b>{{ show(auditDetail.officialScore) }}</p>
        <p v-if="auditDetail.auditedAt"><b>核验时间：</b>{{ auditDetail.auditedAt }}</p>
        <el-row v-if="auditDetail.audited" :gutter="8">
          <el-col :span="12" v-for="k in auditKeys" :key="k" style="margin-bottom: 6px">
            <i :class="auditDetail.items && auditDetail.items[k] ? 'el-icon-check ok' : 'el-icon-close no'"></i>
            {{ auditLabels[k] }}
          </el-col>
        </el-row>
        <p class="conclusion">{{ auditDetail.comment }}</p>
      </div>
      <div slot="footer">
        <el-button size="small" @click="auditDetailVisible = false">关闭</el-button>
      </div>
    </el-dialog>
  </div>
</template>

<script>
import { v2 } from '../../network/v2';
import { onErr } from './common';

export default {
  name: 'RatingManage',
  data() {
    return {
      loading: false,
      submitting: false,
      targetType: 'HOUSE',
      targetId: '',
      summary: null,
      reviews: [],
      reviewForm: { leaseId: '', targetType: 'HOUSE', targetId: '', score: 5, content: '' },
      reviewId: '',
      opContent: '',
      auditHouseId: '',
      auditChecked: [],
      auditDetailVisible: false,
      auditDetail: null,
      auditKeys: ['photoReal', 'addressVerified', 'facilityMatch', 'priceReasonable', 'contractUploaded', 'safetyChecked', 'depositRuleClear', 'noComplaint'],
      auditLabels: {
        photoReal: '照片真实', addressVerified: '地址可核验', facilityMatch: '设施一致', priceReasonable: '价格合理',
        contractUploaded: '合同已上传', safetyChecked: '消防安全', depositRuleClear: '押付规则', noComplaint: '无投诉'
      }
    };
  },
  methods: {
    /**
     * 平台核验仅管理员可见（后端 V2Context.isAdmin：sys_user.role == 2）。
     * 优先读 Vuex（Header 拿到用户后会 commit，可触发重渲染），再回落 localStorage；
     * 不能用 computed 缓存 localStorage 的首次空值。
     */
    isAdminUser() {
      const storeUser = (this.$store && this.$store.state.user) || {};
      if (storeUser && storeUser.id) {
        return Number(storeUser.role) === 2;
      }
      try {
        const user = JSON.parse(localStorage.getItem('loginData') || '{}') || {};
        return Number(user.role) === 2;
      } catch (e) {
        return false;
      }
    },
    show(v) { return (v === null || v === undefined) ? '—' : Number(v).toFixed(1); },
    formatDimensions(d) {
      const keys = Object.keys(d || {});
      if (!keys.length) return '暂无维度分';
      const labels = this.auditLabels;
      return keys.map(function (k) { return (labels[k] || k) + ' ' + d[k]; }).join(' / ');
    },
    loadSummary() {
      if (!this.targetId) { this.$message.warning('请先填写对象 ID'); return; }
      this.loading = true;
      const req = this.targetType === 'HOUSE' ? v2.houseRating(this.targetId) : v2.landlordRating(this.targetId);
      req.then(function (res) {
        this.summary = res;
        this.reviews = res.reviews || [];
      }.bind(this)).catch(this.onError).then(function () { this.loading = false; }.bind(this));
    },
    /**核验结果回读：房东本人或管理员可看最近一次 8 项明细 */
    loadAuditDetail() {
      const houseId = this.targetId || this.auditHouseId;
      if (!houseId) { this.$message.warning('请先填写房源 ID'); return; }
      v2.houseAudit(houseId).then(function (res) {
        this.auditDetail = res;
        this.auditDetailVisible = true;
      }.bind(this)).catch(this.onError);
    },
    houseStateLabel(state) {
      const n = Number(state);
      if (n === 0) { return '审核中'; }
      if (n === 1) { return '已上架'; }
      if (n === 2) { return '已租出'; }
      return '未知';
    },
    submitReview() {
      this.submitting = true;
      v2.submitReview(this.reviewForm).then(function (res) {
        this.$message.success('评价已提交，展示分 ' + this.show(res.displayScore));
        this.targetType = this.reviewForm.targetType;
        this.targetId = this.reviewForm.targetId;
        this.loadSummary();
      }.bind(this)).catch(this.onError).then(function () { this.submitting = false; }.bind(this));
    },
    reply() {
      if (!this.reviewId || !this.opContent) { this.$message.warning('请填写评价 ID 与回复内容'); return; }
      v2.replyReview(this.reviewId, { content: this.opContent })
        .then(function () { this.$message.success('回复成功'); }.bind(this)).catch(this.onError);
    },
    appeal() {
      if (!this.reviewId || !this.opContent) { this.$message.warning('请填写评价 ID 与申诉理由'); return; }
      v2.appealReview(this.reviewId, { reason: this.opContent })
        .then(function () {
          this.$message.success('申诉已提交，期间不计入均分');
          //查询区没填对象 ID 时 loadSummary 会先弹"请先填写对象 ID"误导，有值才刷新
          if (this.targetId) { this.loadSummary(); }
        }.bind(this))
        .catch(this.onError);
    },
    submitAudit() {
      if (!this.auditHouseId) { this.$message.warning('请填写房源 ID'); return; }
      const items = {};
      this.auditKeys.forEach(function (k) { items[k] = false; });
      this.auditChecked.forEach(function (k) { items[k] = true; });
      v2.auditHouse({ houseId: this.auditHouseId, items: items })
        .then(function (res) { this.$message.success('核验分 ' + this.show(res.officialScore)); }.bind(this))
        .catch(this.onError);
    },
    onError: function (err) { onErr(this, err, 'rating'); }
  }
};
</script>

<style scoped>
.v2-page { padding: 12px; }
.metric-label { color: #888; font-size: 13px; }
.metric-value { font-size: 24px; font-weight: bold; margin-top: 6px; }
.ok { color: #22c55e; font-weight: bold; }
.no { color: #ef4444; font-weight: bold; }
.conclusion { margin-top: 10px; padding: 8px; background: #f5f7fa; border-radius: 4px; font-size: 13px; }
</style>
