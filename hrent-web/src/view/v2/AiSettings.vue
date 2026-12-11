<template>
  <div class="ai-settings">
    <div class="page-head">
      <div>
        <div class="page-title">AI 配置中心</div>
        <div class="page-sub">配置模型服务地址、Key 与控制参数；AI 能力已分散嵌入各业务页面，此处只负责配置与用量</div>
      </div>
      <div class="page-actions">
        <el-tag :type="runtime.configured ? 'success' : 'info'" size="small">
          {{ runtime.configured ? '服务已配置' : '服务未配置' }}
        </el-tag>
        <el-tag :type="runtime.active ? 'success' : 'warning'" size="small">
          {{ runtime.active ? '运行时已启用' : '使用 .env 默认配置' }}
        </el-tag>
      </div>
    </div>

    <el-alert
      type="info"
      :closable="false"
      show-icon
      title="AI 产出一律只是建议，需要人工确认才会写入业务数据"
      description="API Key 仅保存在后端内存，重启服务后恢复 .env 配置；页面不会回显明文 Key。"
      class="top-alert"
    ></el-alert>

    <el-row :gutter="20">
      <!-- 连接配置 -->
      <el-col :span="12">
        <div class="panel">
          <div class="panel-title">连接配置</div>
          <el-form :model="conn" label-width="110px" size="small" class="panel-form">
            <el-form-item label="服务地址" required>
              <el-input
                v-model="conn.endpoint"
                placeholder="https://api.deepseek.com/v1"
                :disabled="starting"
              ></el-input>
              <div class="form-tip">OpenAI 兼容接口地址，需以 /v1 结尾</div>
            </el-form-item>
            <el-form-item label="API Key" required>
              <el-input
                v-model="conn.apiKey"
                :type="showKey ? 'text' : 'password'"
                placeholder="sk-..."
                :disabled="starting"
              >
                <el-button slot="append" icon="el-icon-view" @click="showKey = !showKey"></el-button>
              </el-input>
              <div class="form-tip">当前：{{ runtime.keyMasked || '未设置' }}（已掩码，不回显明文）</div>
            </el-form-item>
            <el-form-item label="模型名" required>
              <el-input v-model="conn.model" placeholder="deepseek-chat" :disabled="starting"></el-input>
            </el-form-item>
            <el-form-item label="连通性测试">
              <el-button
                size="small"
                icon="el-icon-link"
                :loading="testing"
                :disabled="starting"
                @click="testConnection"
              >测试连接</el-button>
              <span v-if="testResult" class="form-tip" :class="testResult.ok ? 'ok' : 'err'">
                {{ testResult.message }}<span v-if="testResult.costMs">（{{ testResult.costMs }}ms）</span>
              </span>
            </el-form-item>
            <el-form-item>
              <el-button type="primary" :loading="starting" @click="start">保存并启用</el-button>
              <el-button :loading="stopping" @click="stop">停止并恢复默认</el-button>
            </el-form-item>
          </el-form>
        </div>
      </el-col>

      <!-- 控制参数 -->
      <el-col :span="12">
        <div class="panel">
          <div class="panel-title">控制参数</div>
          <el-form label-width="110px" size="small" class="panel-form">
            <el-form-item label="启用 AI">
              <el-switch v-model="controls.enabled" active-text="开启" inactive-text="关闭"></el-switch>
              <div class="form-tip">关闭后所有 AI 场景直接走规则模板，不再调用模型</div>
            </el-form-item>
            <el-form-item label="温度">
              <el-slider
                v-model="controls.temperature"
                :min="0" :max="1" :step="0.1"
                :disabled="!controls.enabled"
                show-input
              ></el-slider>
              <div class="form-tip">0 最稳定，1 最发散</div>
            </el-form-item>
            <el-form-item label="max_tokens">
              <el-input-number v-model="controls.maxTokens" :min="1" :max="512" :disabled="!controls.enabled"></el-input-number>
              <div class="form-tip">单次输出上限，硬上限 512</div>
            </el-form-item>
            <el-form-item label="重试次数">
              <el-input-number v-model="controls.retries" :min="0" :max="3" :disabled="!controls.enabled"></el-input-number>
            </el-form-item>
            <el-form-item label="失败降级">
              <el-switch v-model="controls.fallbackToRule" active-text="回退规则匹配" inactive-text="直接报错"></el-switch>
            </el-form-item>
            <el-form-item label="思考模式">
              <el-radio-group v-model="controls.thinkingMode" :disabled="!controls.enabled" size="small">
                <el-radio-button label="off">关闭</el-radio-button>
                <el-radio-button label="on">开启</el-radio-button>
                <el-radio-button label="auto">跟随模型</el-radio-button>
              </el-radio-group>
              <div class="form-tip">
                关闭：请求显式带 thinking.type=disabled，最省时省钱（默认）；
                开启：带 enabled，模型先输出推理过程，更慢、更贵；
                跟随模型：不传该字段，由服务端决定
              </div>
            </el-form-item>
            <el-form-item>
              <el-button type="primary" :loading="savingControls" @click="saveControls">保存控制参数</el-button>
            </el-form-item>
          </el-form>
        </div>
      </el-col>
    </el-row>

    <!-- 用量与数据 -->
    <div class="group-title">用量与调用数据</div>
    <el-row :gutter="20">
      <el-col :span="12">
        <div class="panel">
          <div class="panel-title">Token 账本</div>
          <ListState :loading="usageLoading" :error="usageErr" :empty="emptyUsage" empty-text="暂无调用记录" :rows="4" @retry="loadUsage">
            <el-table :data="usage.rows" size="mini" border>
              <el-table-column prop="task" label="场景" width="140"></el-table-column>
              <el-table-column prop="calls" label="调用次数" width="90"></el-table-column>
              <el-table-column prop="tokens" label="Token 合计" width="110"></el-table-column>
              <el-table-column prop="success" label="成功" width="80"></el-table-column>
              <el-table-column prop="failed" label="降级/失败" width="100"></el-table-column>
              <el-table-column label="成功率" width="90">
                <template slot-scope="s">{{ successRate(s.row) }}</template>
              </el-table-column>
            </el-table>
          </ListState>
        </div>
      </el-col>
      <el-col :span="12">
        <div class="panel">
          <div class="panel-title">各场景调用占比</div>
          <ListState :loading="usageLoading" :error="usageErr" :empty="emptyUsage" empty-text="暂无调用记录" :rows="4" @retry="loadUsage">
            <div id="aiUsageChart" class="chart"></div>
          </ListState>
        </div>
      </el-col>
    </el-row>
  </div>
</template>

<script>
import echarts, { tokenColor } from '../../utils/echarts';
import { v2 } from '../../network/v2';
import ListState from '../../components/ListState';

/**
 * AI 配置中心（仅管理员）。
 *
 * 原来的 /aiWorkbench 是一个「演示页」：把房源文案、催缴话术、报修分诊、经营洞察、
 * Token 账本五个场景堆在一个页面上做演示，业务上完全用不上。
 * 现在：
 *   - 四个业务场景已经分别嵌入房源表单、账单列表、报修详情、数据看板；
 *   - 本页只负责「连接配置 + 控制参数 + 用量数据」；
 *   - Token 账本收进本页。
 */
export default {
  name: 'AiSettings',
  components: { ListState },
  data() {
    return {
      runtime: {},
      conn: { endpoint: '', apiKey: '', model: '' },
      showKey: false,
      starting: false,
      stopping: false,
      testing: false,
      testResult: null,
      controls: {
        enabled: true,
        temperature: 0.3,
        maxTokens: 256,
        retries: 0,
        fallbackToRule: true,
        thinkingMode: 'off'
      },
      savingControls: false,
      usageLoading: false,
      usageErr: null,
      usage: { rows: [], total: 0 },
      charts: {}
    };
  },
  computed: {
    emptyUsage() {
      return !this.usageLoading && !this.usageErr && this.usage.rows.length === 0;
    }
  },
  methods: {
    successRate(row) {
      const total = Number(row.calls) || 0;
      if (!total) { return '—'; }
      return ((Number(row.success) || 0) / total * 100).toFixed(1) + '%';
    },
    loadRuntime() {
      const self = this;
      v2.aiRuntime()
        .then(function (res) {
          self.runtime = res || {};
          self.conn.endpoint = res.endpoint || self.conn.endpoint;
          self.conn.model = res.model || self.conn.model;
          if (res.enabled !== undefined) { self.controls.enabled = !!res.enabled; }
          // [docs61-2.5 N6] 后端未配置时回 null（不再是 -1.0 / 0 哨兵值）；
          // null >= 0 在 JS 里为 true，必须先用 != null 挡住，否则表单被夹成假值
          if (res.temperature != null && res.temperature >= 0) {
            self.controls.temperature = res.temperature;
          }
          if (res.maxTokens != null && res.maxTokens > 0) { self.controls.maxTokens = res.maxTokens; }
          if (res.retries !== undefined) { self.controls.retries = res.retries; }
          if (res.fallbackToRule !== undefined) { self.controls.fallbackToRule = !!res.fallbackToRule; }
          if (res.thinkingMode) { self.controls.thinkingMode = res.thinkingMode; }
        })
        .catch(function (err) {
          console.error('[aiSettings] 运行时状态获取失败', err);
        });
    },
    /**连通性测试：后端会真实请求一次模型并返回耗时 */
    testConnection() {
      this.testing = true;
      this.testResult = null;
      const self = this;
      v2.startAiRuntime({
        endpoint: this.conn.endpoint,
        apiKey: this.conn.apiKey,
        model: this.conn.model
      })
        .then(function (res) {
          self.testResult = {
            ok: !!res.ok,
            message: res.ok ? '连接正常' : (res.message || '连接失败'),
            costMs: res.costMs
          };
          if (res.ok) {
            self.loadRuntime();
          }
        })
        .catch(function (err) {
          self.testResult = { ok: false, message: (err && err.message) || '连接失败' };
        })
        .then(function () {
          self.testing = false;
        });
    },
    start() {
      if (!this.conn.endpoint || !this.conn.model) {
        this.$message.warning('请填写服务地址与模型名');
        return;
      }
      if (!this.conn.apiKey) {
        this.$message.warning('请填写 API Key');
        return;
      }
      this.starting = true;
      const self = this;
      v2.startAiRuntime({
        endpoint: this.conn.endpoint,
        apiKey: this.conn.apiKey,
        model: this.conn.model
      })
        .then(function (res) {
          if (res.ok) {
            self.$message.success('AI 服务已启用');
            self.conn.apiKey = '';
            self.loadRuntime();
          } else {
            self.$message.error(res.message || '启动失败');
          }
        })
        .catch(function (err) {
          self.$message.error((err && err.message) || '启动失败');
        })
        .then(function () {
          self.starting = false;
        });
    },
    stop() {
      this.stopping = true;
      const self = this;
      v2.stopAiRuntime()
        .then(function () {
          self.$message.success('已停止，恢复 .env 默认配置');
          self.loadRuntime();
        })
        .catch(function (err) {
          self.$message.error((err && err.message) || '停止失败');
        })
        .then(function () {
          self.stopping = false;
        });
    },
    saveControls() {
      if (this.controls.temperature < 0 || this.controls.temperature > 1) {
        this.$message.warning('温度取值范围为 0~1');
        return;
      }
      // [docs61-2.5 N6] 去掉 `&&` 短路：0 / null 也要进范围校验，不能静默放行保存
      if (this.controls.maxTokens < 1 || this.controls.maxTokens > 512) {
        this.$message.warning('max_tokens 取值范围为 1~512');
        return;
      }
      this.savingControls = true;
      const self = this;
      v2.updateRuntimeControls({
        enabled: this.controls.enabled,
        temperature: this.controls.temperature,
        maxTokens: this.controls.maxTokens,
        retries: this.controls.retries,
        fallbackToRule: this.controls.fallbackToRule,
        thinkingMode: this.controls.thinkingMode
      })
        .then(function () {
          self.$message.success('控制参数已保存');
          self.loadRuntime();
        })
        .catch(function (err) {
          self.$message.error((err && err.message) || '保存失败');
        })
        .then(function () {
          self.savingControls = false;
        });
    },
    loadUsage() {
      this.usageLoading = true;
      this.usageErr = null;
      const self = this;
      v2.aiUsage({ pageNo: 1, pageSize: 20 })
        .then(function (res) {
          const list = (res && res.list) || [];
          const rows = list.map(function (item) {
            return {
              task: item.task || item.scene || '未知',
              calls: Number(item.calls) || Number(item.count) || 0,
              tokens: Number(item.tokens) || Number(item.totalTokens) || 0,
              success: Number(item.success) || 0,
              failed: Number(item.failed) || Number(item.fallback) || 0
            };
          });
          self.usage = { rows: rows, total: (res && res.total) || rows.length };
          self.$nextTick(self.renderUsage);
        })
        .catch(function (err) {
          self.usageErr = err;
        })
        .then(function () {
          self.usageLoading = false;
        });
    },
    renderUsage() {
      const dom = document.getElementById('aiUsageChart');
      if (!dom) { return; }
      if (!this.charts.usage) {
        this.charts.usage = echarts.init(dom);
      }
      const rows = this.usage.rows;
      this.charts.usage.setOption({
        tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
        grid: { left: 100, right: 24, top: 16, bottom: 24 },
        xAxis: { type: 'value', minInterval: 1, axisLabel: { color: tokenColor('--text-secondary') } },
        yAxis: {
          type: 'category',
          data: rows.map(function (r) { return r.task; }),
          axisLabel: { color: tokenColor('--text-secondary') }
        },
        series: [{
          type: 'bar',
          barMaxWidth: 20,
          data: rows.map(function (r) { return r.calls; }),
          itemStyle: { color: tokenColor('--brand-primary'), borderRadius: [0, 4, 4, 0] }
        }]
      }, true);
    },
    resizeCharts() {
      if (this.charts.usage) { this.charts.usage.resize(); }
    }
  },
  mounted() {
    this.loadRuntime();
    this.loadUsage();
    window.addEventListener('resize', this.resizeCharts);
  },
  beforeDestroy() {
    window.removeEventListener('resize', this.resizeCharts);
    Object.keys(this.charts).forEach(function (id) {
      if (this.charts[id]) { this.charts[id].dispose(); }
    }.bind(this));
    this.charts = {};
  }
};
</script>

<style scoped>
.ai-settings {
  padding: 0;
  background-color: var(--bg-page);
  box-sizing: border-box;
}

.page-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  margin-bottom: var(--space-4);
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
  align-items: center;
  gap: var(--space-2);
}

.top-alert {
  margin-bottom: var(--space-4);
}

.group-title {
  margin: var(--space-5) 0 var(--space-3);
  font-size: var(--font-h2);
  font-weight: 600;
  color: var(--text-primary);
}

.panel {
  padding: var(--space-4) var(--space-5);
  margin-bottom: var(--space-4);
  background-color: var(--bg-card);
  border: 1px solid var(--border-base);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-card);
}

.panel-title {
  margin-bottom: var(--space-3);
  font-size: var(--font-h2);
  font-weight: 600;
  color: var(--text-primary);
}

.panel-form {
  max-width: 520px;
}

.form-tip {
  margin-top: 4px;
  font-size: var(--font-caption);
  line-height: 1.5;
  color: var(--text-muted);
}

.form-tip.ok {
  color: var(--color-success);
}

.form-tip.err {
  color: var(--color-danger);
}

.chart {
  width: 100%;
  height: 240px;
}
</style>
