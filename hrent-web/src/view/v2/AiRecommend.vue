<template>
  <div class="v2-page">
    <el-form :model="form" label-width="90px" size="small" style="max-width: 720px">
      <el-form-item label="自然语言">
        <el-input v-model="form.query" placeholder="例如：天河 2500 以内两房 能养猫 近地铁"></el-input>
      </el-form-item>
      <el-form-item label="区域"><el-input v-model="form.filters.region" placeholder="留空则由 query 规则抽取"></el-input></el-form-item>
      <el-form-item label="预算上限(元)"><el-input v-model="budgetYuan" placeholder="留空则不限"></el-input></el-form-item>
      <el-form-item label="户型">
        <el-select v-model="form.filters.rooms" clearable placeholder="不限">
          <el-option v-for="r in [1,2,3,4,5]" :label="r + ' 房'" :value="r" :key="r"></el-option>
        </el-select>
      </el-form-item>
      <el-form-item label="标签">
        <el-checkbox-group v-model="form.filters.tags">
          <el-checkbox label="pet">养宠</el-checkbox>
          <el-checkbox label="metro">近地铁</el-checkbox>
          <el-checkbox label="elevator">电梯</el-checkbox>
          <el-checkbox label="sunny">采光</el-checkbox>
        </el-checkbox-group>
      </el-form-item>
      <el-form-item>
        <el-button type="primary" :loading="loading" @click="search">获取推荐</el-button>
        <el-button :loading="streaming" :disabled="!hasResult" @click="enhanceReasons">AI 理由增强（流式）</el-button>
        <el-tag style="margin-left: 12px" v-if="result">模式：{{ result.mode }}</el-tag>
      </el-form-item>
    </el-form>

    <div v-if="streamStatus" class="stream-status">{{ streamStatus }}</div>

    <el-alert v-if="notice" :title="notice" type="info" show-icon style="margin-bottom: 12px"></el-alert>

    <div v-if="result && result.intent" class="intent">
      解析条件：区域 {{ result.intent.region || '不限' }} / 预算
      {{ result.intent.budgetMax ? fen2yuan(result.intent.budgetMax) + ' 元' : '不限' }} /
      {{ result.intent.rooms || '不限' }} 房 / 标签 {{ (result.intent.tags || []).join(', ') || '无' }}
      （来源 {{ result.intent.source }}）
    </div>

    <el-row :gutter="12" v-if="result">
      <el-col :span="8" v-for="item in (result.list || [])" :key="item.houseId" style="margin-bottom: 12px">
        <el-card shadow="hover">
          <div class="title">{{ item.title || item.houseId }}</div>
          <div class="price">¥ {{ fen2yuan(item.priceFen) }} / 月</div>
          <div class="score">匹配度 {{ item.score }}</div>
          <div class="reason">{{ item.reason }}</div>
          <div style="margin-top: 8px">
            <el-tag v-for="t in (item.hitTags || [])" :key="t" size="mini" style="margin-right: 4px">{{ t }}</el-tag>
          </div>
          <el-button size="mini" style="margin-top: 10px" @click="feedback(item.houseId, 'CLICK')">点此反馈点击</el-button>
        </el-card>
      </el-col>
    </el-row>
    <el-empty v-if="result && (!result.list || result.list.length === 0)" description="没有匹配房源"></el-empty>

    <el-pagination v-if="result && result.total > 0" style="margin-top: 12px" background layout="total, prev, pager, next"
                   :total="result.total" :page-size="form.pageSize" :current-page="form.pageNo"
                   @current-change="onPageChange"></el-pagination>
  </div>
</template>

<script>
import { v2, fen2yuan, yuan2fen } from '../../network/v2';
import { onErr } from './common';

export default {
  name: 'AiRecommend',
  data() {
    return {
      loading: false,
      streaming: false,
      streamStatus: '',
      budgetYuan: '',
      form: { query: '', filters: { region: '', budgetMax: null, rooms: null, tags: [] }, pageNo: 1, pageSize: 10 },
      result: null,
      notice: ''
    };
  },
  computed: {
    hasResult() {
      return !!(this.result && this.result.list && this.result.list.length);
    }
  },
  methods: {
    fen2yuan: fen2yuan,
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
      v2.recommend(payload).then(function (res) {
        this.result = res;
        this.notice = res._notice || '';
      }.bind(this)).catch(this.onError).then(function () { this.loading = false; }.bind(this));
    },
    feedback(houseId, action) {
      v2.aiFeedback({ houseId: houseId, action: action, query: this.form.query })
        .then(function () { this.$message.success('埋点已记录：' + action); }.bind(this))
        .catch(this.onError);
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
.v2-page { padding: 12px; }
.intent { background: #f5f7fa; padding: 10px; border-radius: 4px; margin-bottom: 14px; font-size: 13px; color: #555; }
.title { font-size: 15px; font-weight: bold; }
.price { color: #c0392b; font-size: 18px; margin: 6px 0; }
.score { color: #888; font-size: 13px; }
.reason { margin-top: 8px; font-size: 13px; line-height: 1.5; }
.stream-status { margin: 4px 0 12px; font-size: 12px; color: #0b6ef8; }
</style>
