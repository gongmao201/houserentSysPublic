<template>
  <div class="v2-page ai-workbench">
    <div class="page-head">
      <div>
        <div class="page-title">AI 工作台</div>
        <div class="page-sub">五个高频场景统一入口；所有结果只作建议，需人工确认后才可使用</div>
      </div>
      <el-tag size="small" type="warning">AI 辅助 · 不自动改库</el-tag>
    </div>

    <el-alert
      type="warning"
      :closable="false"
      show-icon
      title="AI 生成内容仅作建议，需人工确认后使用；系统不会自动写房源、发消息、改工单或审批。"
      class="guard-alert"
    ></el-alert>

    <el-card v-if="isAdmin" class="runtime-card" shadow="never">
      <div class="runtime-head">
        <div>
          <span class="runtime-title">模型服务</span>
          <span class="runtime-sub">填写 OpenAI 兼容地址与 API Key，启动前会真实请求一次</span>
        </div>
        <el-tag size="small" :type="runtime.active ? 'success' : (runtime.configured ? 'warning' : 'info')">
          {{ runtime.active ? '运行中' : (runtime.configured ? '已配置' : '未启动') }}
        </el-tag>
      </div>
      <el-form :inline="true" size="small" class="runtime-form">
        <el-form-item label="服务地址">
          <el-input v-model="runtime.endpoint" placeholder="https://api.deepseek.com/v1/chat/completions" style="width: 330px"></el-input>
        </el-form-item>
        <el-form-item label="API Key">
          <el-input v-model="runtime.apiKey" type="password" show-password
                    :placeholder="runtime.keyMasked ? '已配置 ' + runtime.keyMasked + '，留空不修改' : 'sk-...'"
                    style="width: 250px"></el-input>
        </el-form-item>
        <el-form-item label="模型">
          <el-input v-model="runtime.model" placeholder="deepseek-flash" style="width: 150px"></el-input>
        </el-form-item>
      </el-form>
      <div class="runtime-actions">
        <el-button type="primary" :loading="runtime.loading" @click="startRuntime">启动</el-button>
        <el-button v-if="runtime.active" :loading="runtime.stopping" @click="stopRuntime">停止</el-button>
        <span v-if="runtime.message" class="runtime-status" :class="{ 'is-error': runtime.failed }">{{ runtime.message }}</span>
      </div>
      <div class="runtime-hint">
        地址示例：DeepSeek 填 https://api.deepseek.com/v1/chat/completions；本机 Ollama 填 http://127.0.0.1:11434/v1/chat/completions，API Key 可填任意非空值（如 local）。
        Key 只保存在后端内存，不回显、不落库；启动失败会保留当前配置。
      </div>
    </el-card>

    <el-tabs v-model="activeTab" type="border-card" class="workbench-tabs">
      <!-- 1. 房源文案 -->
      <el-tab-pane label="房源文案" name="listing">
        <el-form :inline="true" size="small" class="form-row">
          <el-form-item label="房源 ID">
            <el-input v-model="listing.houseId" placeholder="如 SEEDH0001" style="width: 180px"></el-input>
          </el-form-item>
          <el-form-item label="语气">
            <el-select v-model="listing.tone" style="width: 120px">
              <el-option label="亲和" value="亲和"></el-option>
              <el-option label="专业" value="专业"></el-option>
              <el-option label="活泼" value="活泼"></el-option>
            </el-select>
          </el-form-item>
          <el-form-item label="卖点">
            <el-input v-model="listing.highlights" placeholder="逗号分隔，可留空" style="width: 240px"></el-input>
          </el-form-item>
          <el-form-item>
            <el-button type="primary" :loading="loading.listing" @click="runListing">生成文案</el-button>
          </el-form-item>
        </el-form>

        <div v-if="listingResult" class="result-card">
          <div class="result-head">
            <span class="result-title">{{ listingResult.title }}</span>
            <el-tag size="mini" :type="listingResult.degraded ? 'warning' : 'success'">
              {{ listingResult.source || 'rule' }}{{ listingResult.degraded ? ' · 已降级' : '' }}
            </el-tag>
          </div>
          <p class="copy-text">{{ listingResult.description }}</p>
          <div class="tag-row">
            <el-tag v-for="p in (listingResult.sellingPoints || [])" :key="p" size="small" class="point-tag">{{ p }}</el-tag>
          </div>
          <div class="confirm-row">
            <el-button size="small" type="primary" plain @click="confirmUse('listing')">人工确认采用</el-button>
            <el-button size="small" @click="copyText(listingText)">复制文案</el-button>
            <span v-if="confirmed.listing" class="confirmed">已人工确认（仅本地，不写房源）</span>
          </div>
          <div class="notice">{{ listingResult.notice }}</div>
        </div>
      </el-tab-pane>

      <!-- 2. 催缴话术 -->
      <el-tab-pane label="催缴话术" name="collection">
        <el-form :inline="true" size="small" class="form-row">
          <el-form-item label="账单 ID">
            <el-input v-model="collection.billId" placeholder="如 SEEDR026-3" style="width: 200px"></el-input>
          </el-form-item>
          <el-form-item>
            <el-button type="primary" :loading="loading.collection" @click="runCollection">生成话术</el-button>
          </el-form-item>
        </el-form>
        <el-alert type="info" :closable="false" title="只生成话术，不自动发送；账单已结清会返回 422。"></el-alert>

        <div v-if="collectionResult" class="result-card">
          <div class="result-head">
            <span class="result-title">催缴话术 · 3 个语气</span>
            <el-tag size="mini" :type="collectionResult.degraded ? 'warning' : 'success'">{{ collectionResult.source }}</el-tag>
          </div>
          <div v-for="s in (collectionResult.scripts || [])" :key="s.tone" class="script-item">
            <div class="script-tone">{{ s.tone }}</div>
            <div class="script-text">{{ s.text }}</div>
          </div>
          <div class="confirm-row">
            <el-button size="small" type="primary" plain @click="confirmUse('collection')">人工确认采用</el-button>
            <span v-if="confirmed.collection" class="confirmed">已人工确认（仅本地，不发送）</span>
          </div>
          <div class="notice">{{ collectionResult.notice }}</div>
        </div>
      </el-tab-pane>

      <!-- 3. 报修分诊 -->
      <el-tab-pane label="报修分诊" name="triage">
        <el-form size="small" class="form-row">
          <el-form-item label="报修 ID（可选）">
            <el-input v-model="triage.repairId" placeholder="有工单填工单 ID" style="width: 220px"></el-input>
          </el-form-item>
          <el-form-item label="问题描述">
            <el-input v-model="triage.description" type="textarea" :rows="2" placeholder="例如：厨房闻到很重的燃气味，灶台附近有嘶嘶声" style="width: 520px"></el-input>
          </el-form-item>
          <el-form-item>
            <el-button type="primary" :loading="loading.triage" @click="runTriage">分诊</el-button>
          </el-form-item>
        </el-form>
        <el-alert type="info" :closable="false" title="只给分类/紧急度/建议，不修改工单状态；燃气、漏电、漏水规则优先判 EMERGENCY。"></el-alert>

        <div v-if="triageResult" class="result-card">
          <div class="result-head">
            <span class="result-title">分诊结果</span>
            <el-tag size="mini" :type="triageResult.urgency === 'EMERGENCY' ? 'danger' : 'warning'">{{ triageResult.urgency }}</el-tag>
            <el-tag size="mini">{{ triageResult.category }}</el-tag>
          </div>
          <p><strong>建议处理方：</strong>{{ triageResult.vendor }}</p>
          <ul class="tip-list">
            <li v-for="tip in (triageResult.safetyTips || [])" :key="tip">{{ tip }}</li>
          </ul>
          <div class="confirm-row">
            <el-button size="small" type="primary" plain @click="confirmUse('triage')">人工确认分诊</el-button>
            <span v-if="confirmed.triage" class="confirmed">已人工确认（仅本地，不改工单）</span>
          </div>
          <div class="notice">{{ triageResult.notice }}</div>
        </div>
      </el-tab-pane>

      <!-- 4. 经营洞察 -->
      <el-tab-pane label="经营洞察" name="dashboard">
        <div class="form-row">
          <el-button type="primary" size="small" :loading="loading.dashboard" @click="runDashboard">生成今日洞察</el-button>
          <span class="muted">仅管理员；只送聚合数字，不送租客明细</span>
        </div>

        <div v-if="dashboardResult" class="result-card">
          <div class="result-head">
            <span class="result-title">KPI 快照</span>
            <el-tag size="mini" :type="dashboardResult.degraded ? 'warning' : 'success'">{{ dashboardResult.source }}</el-tag>
          </div>
          <div class="kpi-grid">
            <div class="kpi"><div class="kpi-num">{{ dashboardResult.kpi.totalHouses }}</div><div class="kpi-label">总房源</div></div>
            <div class="kpi"><div class="kpi-num">{{ dashboardResult.kpi.activeLeases }}</div><div class="kpi-label">在租</div></div>
            <div class="kpi"><div class="kpi-num">{{ percent(dashboardResult.kpi.occupancyRate) }}</div><div class="kpi-label">出租率</div></div>
            <div class="kpi"><div class="kpi-num">{{ percent(dashboardResult.kpi.collectionRate) }}</div><div class="kpi-label">回款率</div></div>
            <div class="kpi"><div class="kpi-num">{{ dashboardResult.kpi.overdueCount }}</div><div class="kpi-label">逾期账单</div></div>
          </div>

          <div class="insight-cols">
            <div>
              <div class="col-title">洞察</div>
              <div v-for="(x, i) in (dashboardResult.insights || [])" :key="'i'+i" class="insight-item">
                <span class="index">{{ i + 1 }}</span>{{ x }}
              </div>
            </div>
            <div>
              <div class="col-title">建议动作</div>
              <div v-for="(x, i) in (dashboardResult.actions || [])" :key="'a'+i" class="insight-item action">
                <span class="index">{{ i + 1 }}</span>{{ x }}
              </div>
            </div>
          </div>
          <div class="confirm-row">
            <el-button size="small" type="primary" plain @click="confirmUse('dashboard')">人工确认洞察</el-button>
            <span v-if="confirmed.dashboard" class="confirmed">已人工确认（仅本地，不自动执行）</span>
          </div>
          <div class="notice">{{ dashboardResult.notice }}</div>
        </div>
      </el-tab-pane>

      <!-- 5. 用量账本 -->
      <el-tab-pane label="Token 账本" name="usage">
        <el-form :inline="true" size="small" class="form-row">
          <el-form-item label="日期">
            <el-date-picker v-model="usage.date" type="date" value-format="yyyy-MM-dd" placeholder="今天" style="width: 160px"></el-date-picker>
          </el-form-item>
          <el-form-item>
            <el-button type="primary" :loading="loading.usage" @click="runUsage">查询用量</el-button>
          </el-form-item>
        </el-form>

        <div v-if="usageResult" class="result-card">
          <div class="kpi-grid">
            <div class="kpi"><div class="kpi-num">{{ usageResult.calls }}</div><div class="kpi-label">调用次数</div></div>
            <div class="kpi"><div class="kpi-num">{{ usageResult.tokens }}</div><div class="kpi-label">Tokens</div></div>
            <div class="kpi"><div class="kpi-num">¥{{ usageResult.costYuan }}</div><div class="kpi-label">成本</div></div>
            <div class="kpi"><div class="kpi-num">{{ usageResult.fallbackCalls }}</div><div class="kpi-label">降级次数</div></div>
            <div class="kpi"><div class="kpi-num">{{ usageResult.cacheHits }}</div><div class="kpi-label">缓存命中</div></div>
          </div>
          <el-table :data="usageResult.byTask || []" size="mini" border style="margin-top: 12px">
            <el-table-column prop="task" label="任务"></el-table-column>
            <el-table-column prop="calls" label="调用" width="80"></el-table-column>
            <el-table-column prop="tokens" label="Tokens" width="100"></el-table-column>
            <el-table-column prop="costMicroYuan" label="成本(微元)" width="110"></el-table-column>
          </el-table>
          <div class="notice">日预算 {{ usageResult.dailyBudgetTokens }} tokens / 单用户 {{ usageResult.userDailyBudgetTokens }} tokens</div>
        </div>
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<script>
import { v2 } from '../../network/v2';
import { onErr } from './common';

export default {
  name: 'AiWorkbench',
  data() {
    return {
      activeTab: 'listing',
      runtime: {
        endpoint: '',
        apiKey: '',
        model: 'deepseek-flash',
        keyMasked: '',
        active: false,
        configured: false,
        loading: false,
        stopping: false,
        loaded: false,
        message: '',
        failed: false
      },
      loading: { listing: false, collection: false, triage: false, dashboard: false, usage: false },
      confirmed: { listing: false, collection: false, triage: false, dashboard: false },
      listing: { houseId: 'SEEDH0001', tone: '亲和', highlights: '近地铁,可养宠' },
      listingResult: null,
      collection: { billId: 'SEEDR026-3' },
      collectionResult: null,
      triage: { repairId: '', description: '厨房闻到很重的燃气味，灶台附近有嘶嘶声' },
      triageResult: null,
      dashboardResult: null,
      usage: { date: '' },
      usageResult: null
    };
  },
  computed: {
    isAdmin() {
      return this.$store && this.$store.getters.role === 2;
    },
    listingText() {
      if (!this.listingResult) { return ''; }
      return this.listingResult.title + '\n' + this.listingResult.description + '\n' +
        (this.listingResult.sellingPoints || []).join(' / ');
    }
  },
  watch: {
    isAdmin: {
      immediate: true,
      handler: function (val) {
        if (val) { this.loadRuntime(); }
      }
    }
  },
  methods: {
    loadRuntime() {
      if (!this.isAdmin || this.runtime.loaded || this.runtime.loading) { return; }
      v2.aiRuntime()
        .then(function (res) {
          this.applyRuntime(res);
          this.runtime.loaded = true;
        }.bind(this))
        .catch(function () {
          // 非管理员或接口未上线时静默隐藏状态，不影响五个业务场景
          this.runtime.loaded = true;
        }.bind(this));
    },
    applyRuntime(res) {
      const data = res || {};
      if (data.endpoint) { this.runtime.endpoint = data.endpoint; }
      if (data.model) { this.runtime.model = data.model; }
      this.runtime.keyMasked = data.keyMasked || '';
      this.runtime.active = !!data.active;
      this.runtime.configured = !!data.configured;
    },
    startRuntime() {
      if (!this.runtime.endpoint) {
        this.$message.warning('请填写 AI 服务地址');
        return;
      }
      if (!this.runtime.apiKey && !this.runtime.configured) {
        this.$message.warning('请填写 API Key');
        return;
      }
      this.runtime.loading = true;
      this.runtime.failed = false;
      this.runtime.message = '正在连接并验证服务…';
      v2.startAiRuntime({
        endpoint: this.runtime.endpoint,
        apiKey: this.runtime.apiKey,
        model: this.runtime.model
      }).then(function (res) {
        this.applyRuntime(res);
        if (res && res.ok) {
          this.runtime.apiKey = '';
          this.runtime.message = '启动成功' + (res.latencyMs ? '（' + res.latencyMs + 'ms）' : '') + '，后续 AI 调用已切换到该服务';
          this.$message.success('AI 服务已启动');
        } else {
          this.runtime.failed = true;
          this.runtime.message = (res && res.message) || '启动失败';
          this.$message.error(this.runtime.message);
        }
      }.bind(this)).catch(function (err) {
        this.runtime.failed = true;
        this.runtime.message = (err && err.message) || '启动失败';
        onErr(this, err, 'ai-runtime');
      }.bind(this)).then(function () {
        this.runtime.loading = false;
      }.bind(this));
    },
    stopRuntime() {
      this.runtime.stopping = true;
      v2.stopAiRuntime()
        .then(function (res) {
          this.applyRuntime(res);
          this.runtime.apiKey = '';
          this.runtime.message = '已停止运行时配置，恢复后端 .env 配置';
          this.$message.success('已停止');
        }.bind(this))
        .catch(function (err) { onErr(this, err, 'ai-runtime'); }.bind(this))
        .then(function () { this.runtime.stopping = false; }.bind(this));
    },
    runListing() {
      if (!this.listing.houseId) { this.$message.warning('请填写房源 ID'); return; }
      const highlights = String(this.listing.highlights || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
      this.loading.listing = true;
      v2.listingCopy({ houseId: this.listing.houseId, tone: this.listing.tone, highlights: highlights })
        .then(function (res) { this.listingResult = res; this.confirmed.listing = false; }.bind(this))
        .catch(function (err) { onErr(this, err, 'ai-listing'); }.bind(this))
        .then(function () { this.loading.listing = false; }.bind(this));
    },
    runCollection() {
      if (!this.collection.billId) { this.$message.warning('请填写账单 ID'); return; }
      this.loading.collection = true;
      v2.collectionScript({ billId: this.collection.billId })
        .then(function (res) { this.collectionResult = res; this.confirmed.collection = false; }.bind(this))
        .catch(function (err) { onErr(this, err, 'ai-collection'); }.bind(this))
        .then(function () { this.loading.collection = false; }.bind(this));
    },
    runTriage() {
      if (!this.triage.repairId && !this.triage.description) { this.$message.warning('请填写报修 ID 或问题描述'); return; }
      const body = {};
      if (this.triage.repairId) { body.repairId = this.triage.repairId; }
      if (this.triage.description) { body.description = this.triage.description; }
      this.loading.triage = true;
      v2.repairTriage(body)
        .then(function (res) { this.triageResult = res; this.confirmed.triage = false; }.bind(this))
        .catch(function (err) { onErr(this, err, 'ai-triage'); }.bind(this))
        .then(function () { this.loading.triage = false; }.bind(this));
    },
    runDashboard() {
      this.loading.dashboard = true;
      v2.dashboardInsight({})
        .then(function (res) { this.dashboardResult = res; this.confirmed.dashboard = false; }.bind(this))
        .catch(function (err) { onErr(this, err, 'ai-dashboard'); }.bind(this))
        .then(function () { this.loading.dashboard = false; }.bind(this));
    },
    runUsage() {
      this.loading.usage = true;
      v2.aiUsage(this.usage.date ? { date: this.usage.date } : {})
        .then(function (res) { this.usageResult = res; }.bind(this))
        .catch(function (err) { onErr(this, err, 'ai-usage'); }.bind(this))
        .then(function () { this.loading.usage = false; }.bind(this));
    },
    confirmUse(key) {
      this.confirmed[key] = true;
      this.$message.success('已人工确认。本操作只记录在页面，不会自动写业务数据。');
    },
    copyText(text) {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { this.$message.success('已复制'); }.bind(this));
      } else {
        this.$message.info('当前浏览器不支持自动复制，请手动选择文本');
      }
    },
    percent(v) {
      const n = Number(v);
      if (isNaN(n)) { return '-'; }
      return Math.round(n * 1000) / 10 + '%';
    }
  }
};
</script>

<style scoped>
.ai-workbench { padding: 0; }
.page-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  margin-bottom: var(--space-3);
}
.page-title { font-size: var(--font-h1); font-weight: 700; color: var(--text-primary); }
.page-sub { margin-top: var(--space-1); font-size: var(--font-caption); color: var(--text-muted); }
.guard-alert { margin-bottom: var(--space-3); }
.runtime-card {
  margin-bottom: var(--space-3);
  border-color: var(--border-light);
  background: var(--bg-card);
}
.runtime-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  margin-bottom: var(--space-2);
}
.runtime-title { font-size: var(--font-h2); font-weight: 600; color: var(--text-primary); }
.runtime-sub { margin-left: var(--space-2); font-size: var(--font-caption); color: var(--text-muted); }
.runtime-form { margin-bottom: 0; }
.runtime-form .el-form-item { margin-bottom: var(--space-2); }
.runtime-actions { display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-2); }
.runtime-status { font-size: var(--font-caption); color: var(--color-success); }
.runtime-status.is-error { color: var(--color-danger); }
.runtime-hint {
  margin-top: var(--space-2);
  font-size: var(--font-caption);
  line-height: 1.7;
  color: var(--text-muted);
}
.workbench-tabs { border-color: var(--border-light); }
.form-row { margin-bottom: var(--space-3); }
.result-card {
  margin-top: var(--space-3);
  padding: var(--space-3);
  background: var(--bg-card);
  border: 1px solid var(--border-light);
  border-radius: var(--radius-md);
}
.result-head { display: flex; align-items: center; gap: var(--space-2); margin-bottom: var(--space-2); }
.result-title { font-size: var(--font-h2); font-weight: 600; color: var(--text-primary); }
.copy-text { margin: var(--space-2) 0; line-height: 1.7; color: var(--text-secondary); }
.tag-row { margin: var(--space-2) 0; }
.point-tag { margin-right: var(--space-1); }
.confirm-row { margin-top: var(--space-3); display: flex; align-items: center; gap: var(--space-2); }
.confirmed { font-size: var(--font-caption); color: var(--color-success); }
.notice { margin-top: var(--space-2); font-size: var(--font-caption); color: var(--text-muted); }
.script-item { padding: var(--space-2) 0; border-bottom: 1px dashed var(--border-light); }
.script-tone { font-size: var(--font-caption); color: var(--brand-primary); margin-bottom: 4px; }
.script-text { line-height: 1.7; color: var(--text-secondary); }
.tip-list { margin: var(--space-2) 0; padding-left: 20px; color: var(--text-secondary); line-height: 1.8; }
.kpi-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: var(--space-2); }
.kpi { padding: var(--space-2); background: var(--bg-page); border-radius: var(--radius-sm); text-align: center; }
.kpi-num { font-size: var(--font-h1); font-weight: 700; color: var(--brand-primary); font-variant-numeric: tabular-nums; }
.kpi-label { font-size: var(--font-caption); color: var(--text-muted); margin-top: 2px; }
.insight-cols { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-4); margin-top: var(--space-3); }
.col-title { font-weight: 600; color: var(--text-primary); margin-bottom: var(--space-2); }
.insight-item { line-height: 1.7; color: var(--text-secondary); margin-bottom: var(--space-2); }
.insight-item .index {
  display: inline-block; width: 18px; height: 18px; line-height: 18px; text-align: center;
  margin-right: 6px; border-radius: 50%; background: var(--brand-primary-soft);
  color: var(--brand-primary); font-size: var(--font-caption);
}
.muted { font-size: var(--font-caption); color: var(--text-muted); margin-left: var(--space-2); }
</style>
