<template>
  <div class="v2-page">
    <div class="page-head">
      <div>
        <div class="page-title">评分管理</div>
        <div class="page-sub">平台核验分 + 用户均分合成展示分；评价不足 3 条时启用「新上」保护</div>
      </div>
    </div>

    <el-card class="query-card" shadow="never">
      <el-form :inline="true" size="small">
        <el-form-item label="评价对象">
          <el-radio-group v-model="targetType" @change="onTargetTypeChange">
            <el-radio-button label="HOUSE">房源</el-radio-button>
            <el-radio-button label="LANDLORD">房东</el-radio-button>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="对象 ID">
          <el-input v-model="targetId" clearable placeholder="房源 ID / 房东 ID" @keyup.enter.native="loadSummary"></el-input>
        </el-form-item>
        <el-button type="primary" size="small" :loading="loading" @click="loadSummary">查询评分</el-button>
        <el-button size="small" v-if="targetType === 'HOUSE'" @click="loadAuditDetail">核验记录</el-button>
      </el-form>
    </el-card>

    <el-row :gutter="12" v-if="summary" class="metric-row">
      <el-col :span="6"><el-card shadow="never"><div class="metric-label">平台核验分</div><div class="metric-value tabular-nums">{{ show(summary.officialScore) }}</div></el-card></el-col>
      <el-col :span="6"><el-card shadow="never"><div class="metric-label">用户均分</div><div class="metric-value tabular-nums">{{ show(summary.userScore) }}</div></el-card></el-col>
      <el-col :span="6"><el-card shadow="never"><div class="metric-label">展示分</div><div class="metric-value tabular-nums">{{ show(summary.displayScore) }}</div></el-card></el-col>
      <el-col :span="6"><el-card shadow="never"><div class="metric-label">有效评价数</div><div class="metric-value tabular-nums">{{ summary.reviewCount || 0 }}</div></el-card></el-col>
    </el-row>

    <el-row :gutter="16" class="main-row">
      <!-- 左：评分维度雷达 -->
      <el-col :span="12">
        <el-card class="panel" shadow="never">
          <div slot="header" class="panel-head">
            <span>评分维度</span>
            <el-tag v-if="summary && summary.isNew" type="success" size="mini">新上</el-tag>
          </div>
          <ListState
            :loading="loading"
            :error="loadErr"
            :empty="!loading && !loadErr && !summary"
            empty-text="请先查询评分"
            :rows="3"
            compact
            @retry="loadSummary"
          >
            <div v-if="summary">
              <el-alert
                v-if="summary.isNew"
                type="info"
                :closable="false"
                show-icon
                title="新上保护中（不足 3 条评价，隐藏低分展示）"
                class="isnew-alert"
              ></el-alert>
              <div class="score-row">
                <div class="score-main">
                  <div class="score-value tabular-nums">{{ show(summary.displayScore) }}</div>
                  <div class="score-label">综合展示分</div>
                </div>
                <div class="score-bars">
                  <div class="bar-line">
                    <span class="bar-label">平台核验分</span>
                    <el-progress :percentage="percent(summary.officialScore)" :show-text="false"></el-progress>
                    <span class="bar-num tabular-nums">{{ show(summary.officialScore) }}</span>
                  </div>
                  <div class="bar-line">
                    <span class="bar-label">用户均分</span>
                    <el-progress :percentage="percent(summary.userScore)" :show-text="false"></el-progress>
                    <span class="bar-num tabular-nums">{{ show(summary.userScore) }}</span>
                  </div>
                </div>
              </div>
              <div v-if="hasDimensions" ref="radar" class="radar"></div>
              <div v-else class="muted">暂无维度分</div>
              <div v-if="hasDimensions" class="dim-text">维度：{{ formatDimensions(summary.dimensions) }}</div>
            </div>
          </ListState>
        </el-card>
      </el-col>

      <!-- 右：平台 8 项核验（2×4 Grid + 实时预览 + 已核验回显） -->
      <el-col :span="12">
        <el-card class="panel" shadow="never">
          <div slot="header" class="panel-head">
            <span>平台核验</span>
            <el-tag v-if="auditDetail && auditDetail.audited" type="success" size="mini">
              已核验 {{ show(auditDetail.officialScore) }}
            </el-tag>
          </div>

          <div v-if="!isAdminUser()" class="muted">
            仅管理员可提交核验；可点「核验记录」查看最近一次 8 项明细
          </div>

          <template v-else>
            <el-form :inline="true" size="small">
              <el-form-item label="房源 ID">
                <el-input v-model="auditHouseId" placeholder="默认取查询区房源 ID" @keyup.enter.native="loadAuditEcho"></el-input>
              </el-form-item>
              <el-button size="small" @click="loadAuditEcho">回显已核验项</el-button>
            </el-form>

            <el-checkbox-group v-model="auditChecked" class="audit-grid">
              <el-checkbox v-for="k in auditKeys" :key="k" :label="k" border>{{ auditLabels[k] }}</el-checkbox>
            </el-checkbox-group>

            <div class="audit-preview">
              <span>预览核验分 <b class="tabular-nums">{{ preview.score.toFixed(2) }}</b> / 5.00</span>
              <span>通过 {{ preview.hit }}/{{ preview.total }} 项</span>
              <el-tag :type="preview.passed ? 'success' : 'danger'" size="mini">
                {{ preview.passed ? '可达上架线' : '未达上架线' }}
              </el-tag>
            </div>
            <div v-if="!preview.corePassed" class="muted">
              核心项（照片真实 / 地址可核验 / 消防安全）须全部通过
            </div>

            <div class="audit-actions">
              <el-button type="primary" size="small" :loading="auditing" @click="submitAudit">提交核验</el-button>
              <span class="muted">最终分数以服务端返回为准</span>
            </div>
          </template>
        </el-card>
      </el-col>
    </el-row>

    <el-card class="panel" shadow="never">
      <div slot="header" class="panel-head">
        <span>评价列表（{{ reviews.length }}）</span>
      </div>
      <ListState
        :loading="loading"
        :error="loadErr"
        :empty="!loading && !loadErr && reviews.length === 0"
        empty-text="暂无评价"
        :rows="3"
        compact
        @retry="loadSummary"
      >
        <el-table :data="reviews" border size="small" style="width: 100%">
          <el-table-column prop="userName" label="用户" width="100"></el-table-column>
          <el-table-column prop="score" label="评分" width="80"></el-table-column>
          <el-table-column prop="content" label="内容" show-overflow-tooltip></el-table-column>
          <el-table-column prop="reply" label="房东回复" show-overflow-tooltip></el-table-column>
          <el-table-column prop="createdAt" label="时间" width="180"></el-table-column>
        </el-table>
      </ListState>
    </el-card>

    <el-tabs style="margin-top: 18px">
      <el-tab-pane label="提交评价">
        <!-- [UI-18] rules 校验，错误定位到字段 -->
        <el-form ref="reviewForm" :model="reviewForm" :rules="reviewRules" label-width="100px" size="small" style="max-width: 620px">
          <el-form-item label="租约 ID" prop="leaseId"><el-input v-model="reviewForm.leaseId" placeholder="需已退租且 30 天内"></el-input></el-form-item>
          <el-form-item label="对象类型">
            <el-select v-model="reviewForm.targetType"><el-option label="房源" value="HOUSE"></el-option><el-option label="房东" value="LANDLORD"></el-option></el-select>
          </el-form-item>
          <el-form-item label="对象 ID" prop="targetId"><el-input v-model="reviewForm.targetId"></el-input></el-form-item>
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
    </el-tabs>

    <el-dialog title="平台核验记录" :visible.sync="auditDetailVisible" width="560px">
      <div v-if="auditDetail">
        <p><b>房源 ID：</b>{{ auditDetail.houseId }}　
           <b>房源状态：</b>{{ houseStateLabel(auditDetail.houseState) }}</p>
        <p><b>是否已核验：</b>{{ auditDetail.audited ? '是' : '否' }}　
           <b>核验分：</b>{{ show(auditDetail.officialScore) }}</p>
        <p v-if="auditDetail.auditedAt"><b>核验时间：</b>{{ auditDetail.auditedAt }}</p>
        <div v-if="auditDetail.audited" class="audit-grid audit-grid--readonly">
          <div v-for="k in auditKeys" :key="k" class="audit-cell">
            <i :class="auditDetail.items && auditDetail.items[k] ? 'el-icon-check ok' : 'el-icon-close no'"></i>
            {{ auditLabels[k] }}
          </div>
        </div>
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
import ListState from '../../components/ListState';
import echarts, { tokenColor } from '../../utils/echarts';
import {
  AUDIT_KEYS,
  AUDIT_LABELS,
  auditPreview,
  HOUSE_DIMENSIONS,
  LANDLORD_DIMENSIONS
} from '../../constants/enums';

export default {
  name: 'RatingManage',
  components: { ListState },
  data() {
    return {
      loading: false,
      loadErr: null,
      submitting: false,
      auditing: false,
      targetType: 'HOUSE',
      targetId: '',
      summary: null,
      reviews: [],
      reviewForm: { leaseId: '', targetType: 'HOUSE', targetId: '', score: 5, content: '' },
      // [UI-18] 评价表单校验
      reviewRules: {
        leaseId: [{ required: true, message: '请输入租约 ID', trigger: 'blur' }],
        targetId: [{ required: true, message: '请输入对象 ID', trigger: 'blur' }]
      },
      reviewId: '',
      opContent: '',
      auditHouseId: '',
      auditChecked: [],
      auditDetailVisible: false,
      auditDetail: null,
      auditKeys: AUDIT_KEYS,
      auditLabels: AUDIT_LABELS,
      radarChart: null
    };
  },
  computed: {
    hasDimensions() {
      return !!(this.summary && this.summary.dimensions && Object.keys(this.summary.dimensions).length);
    },
    /**本地预览：Σ权重×5，核心项全过且 ≥3.00 才达上架线（提交以服务端返回为准） */
    preview() {
      const items = {};
      this.auditKeys.forEach(function (k) { items[k] = false; });
      this.auditChecked.forEach(function (k) { items[k] = true; });
      return auditPreview(items);
    }
  },
  mounted() {
    // 从房源详情抽屉「平台核验」跳转过来时带参：预填并自动查询
    const query = this.$route.query || {};
    if (query.targetType === 'HOUSE' || query.targetType === 'LANDLORD') {
      this.targetType = query.targetType;
    }
    if (query.targetId) {
      this.targetId = String(query.targetId);
      this.auditHouseId = this.targetId;
      this.loadSummary();
      if (this.targetType === 'HOUSE') {
        this.loadAuditEcho();
      }
    }
    // 与 ShowData 一致：窗口尺寸变化时雷达需重算，否则会变形
    window.addEventListener('resize', this.resizeRadar);
  },
  beforeDestroy() {
    window.removeEventListener('resize', this.resizeRadar);
    this.disposeRadar();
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
    percent(v) {
      if (v === null || v === undefined) { return 0; }
      return Math.max(0, Math.min(100, Math.round(Number(v) / 5 * 100)));
    },
    /**维度键 → 中文（房源 5 维 / 房东 4 维），不再误用核验项标签 */
    dimensionLabel(key) {
      return HOUSE_DIMENSIONS[key] || LANDLORD_DIMENSIONS[key] || key;
    },
    formatDimensions(d) {
      const self = this;
      const keys = Object.keys(d || {});
      if (!keys.length) { return '暂无维度分'; }
      return keys.map(function (k) { return self.dimensionLabel(k) + ' ' + d[k]; }).join(' / ');
    },
    onTargetTypeChange() {
      //切换对象类型后维度与接口都变了，清掉上一份结果避免错配
      this.summary = null;
      this.reviews = [];
      this.loadErr = null;
      this.disposeRadar();
    },
    loadSummary() {
      if (!this.targetId) { this.$message.warning('请先填写对象 ID'); return; }
      this.loading = true;
      this.loadErr = null;
      const req = this.targetType === 'HOUSE' ? v2.houseRating(this.targetId) : v2.landlordRating(this.targetId);
      req.then(function (res) {
        this.summary = res;
        this.reviews = res.reviews || [];
      }.bind(this)).catch(function (err) {
        this.summary = null;
        this.reviews = [];
        this.loadErr = (err === 'cancel' || err === 'close') ? null : err;
        this.onError(err);
      }.bind(this)).then(function () {
        // 先撤骨架屏再渲染：ListState 骨架用 v-if，loading 期间雷达容器不存在，
        // 渲染早于 loading=false 会让 $refs.radar 为 null（首次查询不出图）
        this.loading = false;
        this.$nextTick(this.renderRadar);
      }.bind(this));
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
    /**
     * 核验面板初始化回显（对齐表 #8：GET /rating/house/{id}/audit）。
     * 非归属人会被后端拒绝，这里静默失败，不打断面板可用性。
     */
    loadAuditEcho() {
      const houseId = this.auditHouseId || this.targetId;
      if (!houseId) { this.$message.warning('请先填写房源 ID'); return; }
      v2.houseAudit(houseId).then(function (res) {
        this.auditDetail = res;
        const items = (res && res.items) || {};
        this.auditChecked = this.auditKeys.filter(function (k) { return !!items[k]; });
      }.bind(this)).catch(function (err) {
        console.warn('[rating] 核验回显失败（可能无权限或未核验过）', err);
      });
    },
    houseStateLabel(state) {
      const n = Number(state);
      if (n === 0) { return '审核中'; }
      if (n === 1) { return '已上架'; }
      if (n === 2) { return '已租出'; }
      return '未知';
    },
    submitReview() {
      // [UI-18] rules 校验替代后端报错兜底
      this.$refs.reviewForm.validate(valid => {
        if (valid) this.doSubmitReview();
      });
    },
    doSubmitReview() {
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
      const houseId = this.auditHouseId || this.targetId;
      if (!houseId) { this.$message.warning('请填写房源 ID'); return; }
      const items = {};
      // 后端要求 8 项全部显式给布尔值，缺项会 400
      this.auditKeys.forEach(function (k) { items[k] = false; });
      this.auditChecked.forEach(function (k) { items[k] = true; });
      this.auditing = true;
      v2.auditHouse({ houseId: houseId, items: items })
        .then(function (res) {
          this.$message.success('核验分 ' + this.show(res.officialScore));
          this.loadAuditEcho();
          if (this.targetId && this.targetType === 'HOUSE') { this.loadSummary(); }
        }.bind(this))
        .catch(this.onError)
        .then(function () { this.auditing = false; }.bind(this));
    },
    renderRadar() {
      if (!this.hasDimensions || !this.$refs.radar) { return; }
      const dims = this.summary.dimensions;
      const keys = Object.keys(dims);
      const self = this;
      const indicator = keys.map(function (k) { return { name: self.dimensionLabel(k), max: 5 }; });
      const values = keys.map(function (k) { return Number(dims[k]) || 0; });
      if (!this.radarChart) {
        this.radarChart = echarts.init(this.$refs.radar);
      }
      this.radarChart.setOption({
        tooltip: {},
        radar: { indicator: indicator, radius: '62%' },
        series: [{
          type: 'radar',
          data: [{ value: values, name: '评分维度' }],
          itemStyle: { color: tokenColor('--brand-primary') }
        }]
      }, true);
    },
    resizeRadar() {
      if (this.radarChart) { this.radarChart.resize(); }
    },
    disposeRadar() {
      if (this.radarChart) {
        this.radarChart.dispose();
        this.radarChart = null;
      }
    },
    onError: function (err) { onErr(this, err, 'rating'); }
  }
};
</script>

<style scoped>
.v2-page { padding: 0; }
.page-head {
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
.query-card {
  margin-bottom: var(--space-3);
  border-color: var(--border-light);
}
.metric-row {
  margin-bottom: var(--space-4);
}
.metric-label {
  color: var(--text-muted);
  font-size: var(--font-caption);
}
.metric-value {
  font-size: var(--font-kpi);
  font-weight: 700;
  margin-top: var(--space-2);
  color: var(--text-primary);
}
.main-row {
  margin-bottom: var(--space-4);
}
.panel {
  border-color: var(--border-light);
  height: 100%;
}
.panel-head {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-weight: 600;
  color: var(--text-primary);
}
.isnew-alert {
  margin-bottom: var(--space-3);
}
.score-row {
  display: flex;
  align-items: center;
  gap: var(--space-5);
}
.score-main {
  text-align: center;
  min-width: 96px;
}
.score-value {
  font-size: var(--font-kpi);
  font-weight: 700;
  color: var(--text-primary);
  line-height: 36px;
}
.score-label {
  font-size: var(--font-caption);
  color: var(--text-muted);
}
.score-bars {
  flex: 1;
}
.bar-line {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin-bottom: var(--space-2);
}
.bar-label {
  font-size: var(--font-caption);
  color: var(--text-secondary);
  min-width: 72px;
}
.bar-line .el-progress {
  flex: 1;
}
.bar-num {
  font-size: var(--font-caption);
  color: var(--text-primary);
  min-width: 32px;
  text-align: right;
}
.radar {
  width: 100%;
  height: 260px;
  margin-top: var(--space-3);
}
.dim-text {
  margin-top: var(--space-2);
  font-size: var(--font-caption);
  color: var(--text-secondary);
}
/* 8 项核验：2 列 × 4 行 Grid */
.audit-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: var(--space-3);
  margin: var(--space-2) 0 var(--space-3);
}
.audit-grid .el-checkbox {
  margin-right: 0;
}
.audit-grid--readonly {
  margin: var(--space-3) 0;
}
.audit-cell {
  font-size: var(--font-body);
  color: var(--text-primary);
}
.audit-preview {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-3);
  font-size: var(--font-body);
  color: var(--text-secondary);
}
.audit-preview b {
  color: var(--text-primary);
  font-size: var(--font-h2);
}
.audit-actions {
  margin-top: var(--space-3);
  display: flex;
  align-items: center;
  gap: var(--space-3);
}
.muted {
  font-size: var(--font-caption);
  color: var(--text-muted);
}
.ok { color: var(--color-success); font-weight: bold; }
.no { color: var(--color-danger); font-weight: bold; }
.conclusion {
  margin-top: var(--space-3);
  padding: var(--space-2);
  background: var(--bg-page);
  border-radius: var(--radius-tag);
  font-size: var(--font-body);
}
</style>
