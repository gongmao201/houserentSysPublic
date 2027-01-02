<template>
  <div class="v2-page">
    <PageHeader
      eyebrow="内容与风控"
      title="聊天审核 · 纠纷队列"
      sub="被标记消息 ±5 条上下文；支持警告 / 禁言 / 关闭与哈希链校验（append-only，无删改接口）"
    >
      <template v-slot:actions>
        <el-button type="primary" size="small" :loading="loading" @click="load(1)">刷新队列</el-button>
      </template>
    </PageHeader>

    <ListState
      :loading="loading"
      :error="loadErr"
      :empty="!loading && !loadErr && list.length === 0"
      empty-text="暂无被标记消息"
      :rows="4"
      @retry="load(1)"
    >
      <div v-for="item in list" :key="item.message.id" class="dispute-card">
        <div class="dispute-head">
          <div class="dispute-title">
            <el-tag size="mini" type="danger">敏感词命中</el-tag>
            <span class="conv-id">会话 {{ short(item.conversation.id) }}</span>
            <el-tag size="mini" :type="statusType(item.conversation.status)">{{ item.conversation.statusText }}</el-tag>
          </div>
          <div class="dispute-meta">
            <span>房源 {{ item.conversation.houseId }}</span>
            <span>{{ item.message.createTime }}</span>
            <span>{{ roleText(item.message.senderRole) }} {{ short(item.message.senderId) }}</span>
          </div>
        </div>

        <!-- 上下文 ±5：前 / 命中 / 后 -->
        <div class="context">
          <div
            v-for="m in item.contextBefore"
            :key="m.id"
            class="ctx-line"
          >
            <span class="ctx-time">{{ m.createTime }}</span>
            <span class="ctx-who">{{ roleText(m.senderRole) }}</span>
            <span class="ctx-text">{{ m.content }}</span>
          </div>
          <div class="ctx-line ctx-hit">
            <span class="ctx-time">{{ item.message.createTime }}</span>
            <span class="ctx-who">{{ roleText(item.message.senderRole) }}</span>
            <span class="ctx-text">{{ item.message.content }}</span>
            <el-tag size="mini" type="danger">{{ item.message.flagReason || '敏感词' }}</el-tag>
          </div>
          <div
            v-for="m in item.contextAfter"
            :key="m.id"
            class="ctx-line"
          >
            <span class="ctx-time">{{ m.createTime }}</span>
            <span class="ctx-who">{{ roleText(m.senderRole) }}</span>
            <span class="ctx-text">{{ m.content }}</span>
          </div>
        </div>

        <div class="action-bar">
          <!-- [P1] CLOSED 是终态：只允许显式“重新开启”，不再用 WARN/MUTE 隐式复活 -->
          <template v-if="item.conversation && item.conversation.status === 4">
            <el-button size="mini" type="success" @click="moderate(item, 'REOPEN')">重新开启</el-button>
          </template>
          <template v-else>
            <el-button size="mini" type="warning" @click="moderate(item, 'WARN')">警告</el-button>
            <el-button size="mini" type="danger" @click="moderate(item, 'MUTE', 'TENANT')">禁言租客</el-button>
            <el-button size="mini" type="danger" @click="moderate(item, 'MUTE', 'LANDLORD')">禁言房东</el-button>
            <el-button size="mini" @click="moderate(item, 'UNMUTE')">解除禁言</el-button>
            <el-button size="mini" type="info" @click="moderate(item, 'CLOSE')">关闭会话</el-button>
          </template>
          <el-button size="mini" plain :loading="verifyingId === item.conversation.id" @click="verify(item)">
            哈希链校验
          </el-button>
        </div>

        <div v-if="item.verifyResult" class="verify-box">
          <el-alert
            :type="item.verifyResult.ok ? 'success' : 'error'"
            :closable="false"
            show-icon
            :title="item.verifyResult.ok
              ? '哈希链完整（' + item.verifyResult.total + ' 条）'
              : '发现篡改 ' + item.verifyResult.tamperedCount + ' 条：' + (item.verifyResult.tamperedIds || []).join(', ')"
          ></el-alert>
        </div>
      </div>
    </ListState>

    <div class="pager" v-if="count > 0">
      <el-pagination
        layout="total, prev, pager, next"
        :total="count"
        :page-size="pageSize"
        :current-page.sync="pageNo"
        @current-change="load"
      ></el-pagination>
    </div>
  </div>
</template>

<script>
import { v2 } from '../../network/v2';
import { onErr } from './common';
import ListState from '../../components/ListState';
import PageHeader from '../../components/common/PageHeader';

export default {
  name: 'ChatModeration',
  components: { ListState, PageHeader },
  data() {
    return {
      loading: false,
      loadErr: null,
      submitting: false,
      verifyingId: null,
      list: [],
      count: 0,
      pageNo: 1,
      pageSize: 10
    };
  },
  created() {
    this.load(1);
  },
  methods: {
    short(id) {
      return id ? String(id).slice(0, 8) : '-';
    },
    roleText(role) {
      return Number(role) === 1 ? '房东' : '租客';
    },
    statusType(status) {
      const map = { 0: 'info', 1: 'warning', 2: 'danger', 3: 'danger', 4: 'info' };
      return map[status] || 'info';
    },
    load(page) {
      if (page) { this.pageNo = page; }
      this.loading = true;
      this.loadErr = null;
      v2.chatDisputes({ page: this.pageNo, pageSize: this.pageSize })
        .then((res) => {
          // 逐条挂 verifyResult，避免整页刷新丢结果
          this.list = (res.list || []).map((x) => Object.assign({}, x, { verifyResult: null }));
          this.count = res.count || 0;
          this.loading = false;
        })
        .catch((err) => {
          this.loadErr = err;
          this.loading = false;
          onErr(this, err, 'chat-disputes');
        });
    },
    reloadAfterConflict() {
      this.load();
    },
    moderate(item, action, targetRole) {
      const convId = item.conversation.id;
      const labels = {
        WARN: '警告',
        MUTE: '禁言',
        UNMUTE: '解除禁言',
        CLOSE: '关闭会话',
        REOPEN: '重新开启'
      };
      this.$prompt('请填写处理原因（留空使用默认文案）', labels[action] + ' · 会话 ' + this.short(convId), {
        confirmButtonText: '确定',
        cancelButtonText: '取消',
        inputPlaceholder: '处理原因'
      }).then(({ value }) => {
        this.submitting = true;
        const payload = { action: action, reason: value || '' };
        if (action === 'MUTE') { payload.targetRole = targetRole; }
        return v2.chatModerate(convId, payload).then(() => {
          this.$message.success(labels[action] + '成功');
          this.submitting = false;
          this.load();
        });
      }).catch((err) => {
        this.submitting = false;
        onErr(this, err, 'chat-moderate');
      });
    },
    verify(item) {
      const convId = item.conversation.id;
      this.verifyingId = convId;
      v2.chatVerify(convId)
        .then((res) => {
          item.verifyResult = res;
          this.verifyingId = null;
          if (res.ok) {
            this.$message.success('哈希链完整');
          } else {
            this.$message.error('发现篡改 ' + res.tamperedCount + ' 条');
          }
        })
        .catch((err) => {
          this.verifyingId = null;
          onErr(this, err, 'chat-verify');
        });
    }
  }
};
</script>

<style scoped>
.dispute-card {
  background: var(--bg-card);
  border: 1px solid var(--border-base);
  border-radius: 8px;
  padding: 14px 16px;
  margin-bottom: 12px;
}

.dispute-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10px;
}

.dispute-title {
  display: flex;
  align-items: center;
  gap: 8px;
}

.conv-id {
  font-family: 'SFMono-Regular', Consolas, monospace;
  font-size: 12px;
  color: var(--text-muted);
}

.dispute-meta {
  display: flex;
  gap: 12px;
  font-size: 12px;
  color: var(--text-muted);
}

.context {
  background: var(--bg-subtle);
  border-radius: 6px;
  padding: 8px 12px;
  margin-bottom: 10px;
}

.ctx-line {
  display: flex;
  align-items: baseline;
  gap: 10px;
  padding: 3px 0;
  font-size: 13px;
  color: var(--text-secondary);
}

.ctx-hit {
  background: var(--state-danger-bg);
  border-radius: 4px;
  padding: 6px 8px;
  margin: 4px 0;
  color: var(--state-danger-text);
  font-weight: 600;
}

.ctx-time {
  font-family: Consolas, monospace;
  font-size: 11px;
  color: var(--state-muted-ink);
  white-space: nowrap;
}

.ctx-who {
  color: var(--text-muted);
  white-space: nowrap;
}

.ctx-text {
  flex: 1;
  word-break: break-all;
}

.action-bar {
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
}

.verify-box {
  margin-top: 10px;
}

.pager {
  display: flex;
  justify-content: flex-end;
  padding: 8px 0;
}
</style>
