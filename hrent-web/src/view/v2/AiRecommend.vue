<template>
  <div class="v2-page">
    <div class="page-head">
      <div>
        <div class="page-title">AI 推荐</div>
        <div class="page-sub">自然语言 → 结构化意图 → 推荐房源与理由</div>
      </div>
    </div>

    <el-card class="search-card" shadow="never">
      <div class="search-bar">
        <el-input
          v-model="form.query"
          class="search-input"
          placeholder="例如：天河 2500 以内两房 能养猫 近地铁"
          @keyup.enter.native="search"
        ></el-input>
        <el-button type="primary" :loading="loading" @click="search">智能推荐</el-button>
      </div>

      <!-- 意图芯片：后端解析出的结构化条件 -->
      <div v-if="intentChips.length" class="chip-row">
        <span class="chip-label">已识别条件</span>
        <el-tag v-for="chip in intentChips" :key="chip" size="small" class="intent-chip">{{ chip }}</el-tag>
        <span class="muted">来源 {{ result.intent.source }}</span>
      </div>

      <el-collapse v-model="advancedOpen" class="advanced">
        <el-collapse-item title="高级筛选" name="advanced">
          <el-form :model="form" label-width="110px" size="small">
            <el-form-item label="区域"><el-input v-model="form.filters.region" placeholder="留空则由 query 规则抽取"></el-input></el-form-item>
            <el-form-item label="预算上限(元)"><el-input v-model="budgetYuan" placeholder="留空则不限"></el-input></el-form-item>
            <el-form-item label="户型">
              <el-select v-model="form.filters.rooms" clearable placeholder="不限">
                <el-option v-for="r in [1,2,3,4,5]" :label="r + ' 房'" :value="r" :key="r"></el-option>
              </el-select>
            </el-form-item>
            <el-form-item label="标签">
              <el-checkbox-group v-model="form.filters.tags">
                <el-checkbox v-for="(label, key) in tagLabels" :key="key" :label="key">{{ label }}</el-checkbox>
              </el-checkbox-group>
            </el-form-item>
          </el-form>
        </el-collapse-item>
      </el-collapse>
    </el-card>

    <el-alert v-if="notice" :title="notice" type="warning" show-icon class="notice-alert"></el-alert>

    <!-- 失败保留上次结果不白屏：只加一条可重试的错误条 -->
    <el-alert
      v-if="loadErr"
      type="error"
      :closable="false"
      show-icon
      :title="loadErr.message || '推荐服务繁忙，请稍后再试'"
      class="notice-alert"
    >
      <div class="err-actions">
        <el-button size="mini" type="primary" icon="el-icon-refresh" @click="fetch">重试</el-button>
        <span v-if="loadErr.traceId" class="muted tabular-nums">traceId: {{ loadErr.traceId }}</span>
      </div>
    </el-alert>

    <div v-if="streamStatus" class="stream-status">{{ streamStatus }}</div>

    <div v-if="loading && !result" class="skeleton-box">
      <el-skeleton :rows="4" animated></el-skeleton>
    </div>

    <div v-if="result" v-loading="loading" class="result-box">
      <div class="result-head">
        <span class="result-count">共 {{ result.total || 0 }} 套</span>
        <el-tag size="mini">模式：{{ result.mode }}</el-tag>
        <div class="result-actions">
          <el-button size="small" :loading="streaming" :disabled="!hasResult" @click="enhanceReasons">AI 理由增强（流式）</el-button>
        </div>
      </div>

      <!-- 双列推荐卡：后端 recommend 不返回封面图字段，图片在房源详情抽屉里看 -->
      <el-row :gutter="16">
        <el-col :span="12" v-for="item in (result.list || [])" :key="item.houseId">
          <el-card shadow="hover" class="house-card" @click.native="openHouse(item)">
            <div class="card-head">
              <div class="title">{{ item.title || item.houseId }}</div>
              <div class="price tabular-nums">¥ {{ fen2yuan(item.priceFen) }}<span class="price-unit"> / 月</span></div>
            </div>

            <div class="match-row">
              <span class="match-label">匹配度</span>
              <el-progress :percentage="matchPercent(item.score)" :show-text="false" class="match-bar"></el-progress>
              <span class="match-num tabular-nums">{{ matchPercent(item.score) }}%</span>
            </div>

            <div v-if="item.hitTags && item.hitTags.length" class="tag-row">
              <el-tag v-for="t in item.hitTags" :key="t" size="mini" class="hit-tag">{{ tagLabel(t) }}</el-tag>
            </div>

            <div class="reason">
              <span class="reason-label">AI 理由</span>
              <TypewriterText :text="item.reason"></TypewriterText>
              <!-- [CMP-01] AI 合规角标：字段缺失也渲染（合规优先） -->
              <el-tag v-if="aiGenerated" size="mini" type="info" effect="plain" class="ai-badge">〖AI生成内容〗</el-tag>
            </div>

            <div class="card-foot">
              <el-button size="mini" @click.stop="feedback(item.houseId, 'CLICK')">点此反馈点击</el-button>
              <span class="muted">点击卡片查看房源详情</span>
            </div>
          </el-card>
        </el-col>
      </el-row>

      <el-empty v-if="!result.list || result.list.length === 0" description="没有匹配房源"></el-empty>

      <el-pagination
        v-if="result.total > 0"
        style="margin-top: 12px"
        background
        layout="total, prev, pager, next"
        :total="result.total"
        :page-size="form.pageSize"
        :current-page="form.pageNo"
        @current-change="onPageChange"
      ></el-pagination>
    </div>
  </div>
</template>

<script>
import { v2, fen2yuan, yuan2fen } from '../../network/v2';
import { onErr } from './common';
import TypewriterText from '../../components/TypewriterText';
import { AI_TAG_LABELS } from '../../constants/enums';

export default {
  name: 'AiRecommend',
  components: { TypewriterText },
  data() {
    return {
      loading: false,
      loadErr: null,
      streaming: false,
      streamStatus: '',
      budgetYuan: '',
      advancedOpen: [],
      tagLabels: AI_TAG_LABELS,
      form: { query: '', filters: { region: '', budgetMax: null, rooms: null, tags: [] }, pageNo: 1, pageSize: 10 },
      result: null,
      notice: ''
    };
  },
  computed: {
    hasResult() {
      return !!(this.result && this.result.list && this.result.list.length);
    },
    // [CMP-01] 跨线契约：后端返回 aiGenerated=true；缺失时默认按 AI 内容渲染角标
    aiGenerated() {
      return !this.result || this.result.aiGenerated !== false;
    },
    /**后端解析出的意图 → 芯片文案（区域 / 预算 / 户型 / 标签） */
    intentChips() {
      const intent = this.result && this.result.intent;
      if (!intent) { return []; }
      const chips = [];
      if (intent.region) { chips.push('区域：' + intent.region); }
      if (intent.budgetMax) { chips.push('预算：≤' + fen2yuan(intent.budgetMax) + ' 元'); }
      if (intent.rooms) { chips.push('户型：' + intent.rooms + ' 房'); }
      const self = this;
      (intent.tags || []).forEach(function (t) { chips.push('标签：' + self.tagLabel(t)); });
      return chips;
    }
  },
  methods: {
    fen2yuan: fen2yuan,
    tagLabel(t) { return this.tagLabels[t] || t; },
    /**score 是 0~1 的小数（后端 BigDecimal），展示成百分比 */
    matchPercent(score) {
      const n = Number(score);
      if (isNaN(n)) { return 0; }
      return Math.max(0, Math.min(100, Math.round(n * 100)));
    },
    //查询入口：回到第 1 页再发请求
    search() {
      this.form.pageNo = 1;
      this.fetch();
    },
    onPageChange(p) {
      this.form.pageNo = p;
      this.fetch();
    },
    fetch() {
      const payload = {
        query: this.form.query,
        filters: {
          region: this.form.filters.region || null,
          rooms: this.form.filters.rooms || null,
          tags: this.form.filters.tags
        },
        pageNo: this.form.pageNo,
        pageSize: this.form.pageSize
      };
      //纯空格会被 Number(' ')==0 转成 0 分预算，先 trim 再判空
      const budgetStr = String(this.budgetYuan === null || this.budgetYuan === undefined ? '' : this.budgetYuan).trim();
      if (budgetStr !== '') {
        try { payload.filters.budgetMax = yuan2fen(budgetStr); }
        catch (e) { this.$message.error(e.message); return; }
      }
      this.loading = true;
      this.notice = '';
      this.loadErr = null;
      v2.recommend(payload).then(function (res) {
        this.result = res;
        this.notice = res._notice || '';
      }.bind(this)).catch(function (err) {
        // 保留上次结果不白屏，只把错误挂到错误条上
        this.loadErr = (err === 'cancel' || err === 'close') ? null : err;
        this.onError(err);
      }.bind(this)).then(function () { this.loading = false; }.bind(this));
    },
    /**埋点上报；silent=true 时不弹提示（卡片点击跳转用） */
    feedback(houseId, action, silent) {
      v2.aiFeedback({ houseId: houseId, action: action, query: this.form.query })
        .then(function () {
          if (!silent) { this.$message.success('埋点已记录：' + action); }
        }.bind(this))
        .catch(this.onError);
    },
    /**卡片点击：静默上报 CLICK + 跳房源列表并打开详情抽屉 */
    openHouse(item) {
      this.feedback(item.houseId, 'CLICK', true);
      this.$router.push({ path: '/houseManage', query: { houseId: item.houseId } });
    },
    /**
     * SSE 理由增强：后端先推 template（模板文案）再推 reason（模型增强文案），
     * 这里按 houseId 回写到当前结果卡片，流式刷新用户可见的理由。
     */
    enhanceReasons() {
      if (!this.hasResult) { this.$message.warning('请先获取推荐结果'); return; }
      const list = this.result.list;
      const byId = {};
      list.forEach(function (item) { byId[item.houseId] = item; });
      const ids = list.slice(0, 10).map(function (item) { return item.houseId; });
      this.streaming = true;
      this.streamStatus = '已连接，等待模板文案…';
      v2.reasonStream({ houseIds: ids }, {
        onEvent: function (name, data) {
          if (name === 'meta') {
            this.streamStatus = '共 ' + data.total + ' 条，正在增强…';
          } else if (name === 'template') {
            if (byId[data.houseId]) {
              byId[data.houseId].reason = data.reason;
              byId[data.houseId].reasonSource = data.source;
            }
            this.streamStatus = '模板文案已就绪，等待模型增强…';
          } else if (name === 'reason') {
            if (byId[data.houseId]) {
              byId[data.houseId].reason = data.reason;
              byId[data.houseId].reasonSource = data.source;
            }
          } else if (name === 'done') {
            this.streamStatus = '流式增强结束：' +
              (data.mode === 'llm' ? '模型增强' : '规则文案') +
              '，已增强 ' + (data.enhanced || 0) + ' 条';
          }
        }.bind(this)
      }).then(function () {
        this.streaming = false;
      }.bind(this)).catch(function (err) {
        this.streaming = false;
        this.streamStatus = '';
        this.$message.error('流式增强失败：' + ((err && err.message) || '未知错误') + '（不影响已展示的模板文案）');
      }.bind(this));
    },
    onError: function (err) { onErr(this, err, 'ai'); }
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
.search-card {
  border-color: var(--border-light);
  margin-bottom: var(--space-3);
}
.search-bar {
  display: flex;
  gap: var(--space-2);
}
.search-input {
  flex: 1;
}
.chip-row {
  margin-top: var(--space-3);
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
}
.chip-label {
  font-size: var(--font-caption);
  color: var(--text-secondary);
}
.intent-chip {
  background-color: var(--brand-primary-soft);
  border-color: var(--brand-primary-soft);
  color: var(--brand-primary);
}
.advanced {
  margin-top: var(--space-3);
  border-top: 1px solid var(--border-light);
}
.notice-alert {
  margin-bottom: var(--space-3);
}
.err-actions {
  margin-top: var(--space-2);
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.stream-status {
  margin: 0 0 var(--space-3);
  font-size: var(--font-caption);
  color: var(--brand-primary);
}
.skeleton-box {
  padding: var(--space-4) 0;
}
.result-head {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  margin-bottom: var(--space-3);
}
.result-count {
  font-weight: 600;
  color: var(--text-primary);
}
.result-actions {
  margin-left: auto;
}
.house-card {
  margin-bottom: var(--space-4);
  cursor: pointer;
}
.card-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-3);
}
.title {
  font-size: var(--font-h2);
  font-weight: 600;
  color: var(--text-primary);
}
.price {
  color: var(--color-danger);
  font-size: var(--font-h2);
  font-weight: 700;
  white-space: nowrap;
}
.price-unit {
  font-size: var(--font-caption);
  font-weight: 400;
  color: var(--text-muted);
}
.match-row {
  margin-top: var(--space-3);
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.match-label {
  font-size: var(--font-caption);
  color: var(--text-secondary);
  min-width: 48px;
}
.match-bar {
  flex: 1;
}
.match-num {
  font-size: var(--font-caption);
  color: var(--text-primary);
  min-width: 36px;
  text-align: right;
}
.tag-row {
  margin-top: var(--space-2);
}
.hit-tag {
  margin-right: var(--space-1);
}
.reason {
  margin-top: var(--space-3);
  font-size: var(--font-body);
  line-height: 1.6;
  color: var(--text-secondary);
}
.reason-label {
  margin-right: var(--space-2);
  font-size: var(--font-caption);
  color: var(--text-muted);
}
.ai-badge {
  margin-left: var(--space-2);
  vertical-align: middle;
}
.card-foot {
  margin-top: var(--space-3);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}
.muted {
  font-size: var(--font-caption);
  color: var(--text-muted);
}
</style>
