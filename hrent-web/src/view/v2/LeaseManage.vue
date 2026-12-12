<template>
  <div class="v2-page">
    <div class="page-head">
      <div>
        <div class="page-title">租约管理</div>
        <div class="page-sub">
          租约状态机：生效中 → 已到期 / 已退租 / 已解约；退租确认会开启 30 天评价窗口。
          列表默认「生效中优先、最快到期在前」，30 天内到期会标红
        </div>
      </div>
      <el-button size="small" icon="el-icon-refresh" :loading="loading" @click="reload">刷新</el-button>
    </div>

    <el-form :inline="true" size="small" class="filter-bar">
      <el-form-item label="状态">
        <el-select v-model="status" clearable placeholder="全部" style="width: 150px" @change="reload">
          <el-option v-for="s in statuses" :key="s.value" :label="s.label" :value="s.value"></el-option>
        </el-select>
      </el-form-item>
      <el-form-item label="租约号">
        <el-input v-model="keyword" clearable placeholder="按租约号/房源/租客过滤" style="width: 220px"></el-input>
      </el-form-item>
      <el-button type="primary" size="small" :loading="loading" @click="search">查询</el-button>
      <el-button size="small" @click="resetSearch">重置</el-button>
    </el-form>

    <ListState
      :loading="loading"
      :error="loadErr"
      :empty="!loading && !loadErr && pagedList.length === 0"
      empty-text="暂无租约"
      @retry="loadList"
    >
      <el-table :data="pagedList" border size="small" style="width: 100%">
      <el-table-column label="租约号" width="100" show-overflow-tooltip>
        <template slot-scope="scope">{{ shortId(scope.row.id) }}</template>
      </el-table-column>
      <el-table-column prop="houseTitle" label="房源" min-width="180" show-overflow-tooltip></el-table-column>
      <!-- 租客/房东、起租/到期/退租各合两行：减少 3 列后 1280 宽度不再横向滚动 -->
      <el-table-column label="租客/房东" width="130" show-overflow-tooltip>
        <template slot-scope="scope">
          <!-- [FIX-id] 优先显示姓名，拿不到才退回编号并加前缀，避免主键被当业务号读 -->
          <div :title="scope.row.tenantId">{{ person(scope.row.tenantName, scope.row.tenantId) }}</div>
          <div class="cell-sub" :title="scope.row.landlordId">{{ person(scope.row.landlordName, scope.row.landlordId) }}</div>
        </template>
      </el-table-column>
      <el-table-column label="月租(元)" width="96" align="right">
        <template slot-scope="scope"><MoneyText :fen="scope.row.moneyFen"></MoneyText></template>
      </el-table-column>
      <el-table-column label="租期" width="190">
        <template slot-scope="scope">
          <!-- 起止日缺失时原来渲染成裸「~」，读起来像坏数据；统一给占位 -->
          <div>{{ periodText(scope.row) }}</div>
          <div class="cell-sub">{{ scope.row.actualEndDate ? "退租 " + scope.row.actualEndDate : "未退租" }}</div>
        </template>
      </el-table-column>
      <el-table-column label="状态" width="100">
        <template slot-scope="scope">
          <!-- 未知状态不能渲染成无字空色块（原 el-tag 内容为空，只有一个浅蓝胶囊） -->
          <el-tag v-if="statusKnown(scope.row.status)" :type="tagType(scope.row.status)">{{ statusLabel(scope.row.status) }}</el-tag>
          <span v-else class="cell-sub" :title="'未知租约状态：' + scope.row.status">未知状态</span>
          <!-- [SORT-01] 生效中且 30 天内到期：续租沟通窗口，值得在列表里就被看见 -->
          <el-tag
            v-if="expiringSoon(scope.row)"
            type="warning"
            size="mini"
            class="expire-tag"
            :title="'到期日 ' + scope.row.endDate + '，还剩 ' + daysToEnd(scope.row) + ' 天'"
          >{{ daysToEnd(scope.row) }} 天后到期</el-tag>
        </template>
      </el-table-column>
      <!-- [UI-P1-9] 操作列原先是「实心红 退租确认 + 实心白 详情 + 更多」三颗并排，
           整屏十几行铺开就是一片红，破坏主次（同一问题在账单页修过）。现在：
           详情=文字按钮（最低权重，只读操作）｜退租确认=danger 描边（有语义但不抢眼）｜更多=图标按钮 -->
      <el-table-column label="操作" width="196">
        <template slot-scope="scope">
          <div class="op-cell">
            <el-button type="text" size="mini" class="op-link" @click="openDetail(scope.row.id)">详情</el-button>
            <el-button
              size="mini"
              type="danger"
              plain
              v-if="canTransit(scope.row, 'TERMINATED')"
              :disabled="actingId === scope.row.id"
              @click="openTerminate(scope.row)"
            >退租确认</el-button>
            <el-dropdown
              size="mini"
              trigger="click"
              v-if="canTransit(scope.row, 'EXPIRED') || canTransit(scope.row, 'CANCELLED')"
              @command="onMoreCommand"
            >
              <el-button
                size="mini"
                icon="el-icon-more"
                class="op-more"
                title="更多操作"
                aria-label="更多操作"
                :disabled="actingId === scope.row.id"
              ></el-button>
              <el-dropdown-menu slot="dropdown">
                <el-dropdown-item
                  v-if="canTransit(scope.row, 'EXPIRED') && canMarkExpire(scope.row)"
                  :command="{ action: 'expire', row: scope.row }"
                >标记到期</el-dropdown-item>
                <el-dropdown-item
                  v-if="canTransit(scope.row, 'CANCELLED')"
                  :command="{ action: 'cancel', row: scope.row }"
                >解约</el-dropdown-item>
              </el-dropdown-menu>
            </el-dropdown>
          </div>
        </template>
      </el-table-column>
      </el-table>
    </ListState>

    <el-pagination
      v-if="!loading && !loadErr && pagedList.length"
      style="margin-top: 12px"
      background
      layout="total, sizes, prev, pager, next"
      :page-sizes="[10, 20, 50]"
      :total="total"
      :page-size="pageSize"
      :current-page="currentPage"
      @size-change="onSizeChange"
      @current-change="onPageChange"
    ></el-pagination>

    <!-- 详情 -->
    <el-dialog title="租约详情" :visible.sync="detailVisible" width="680px">
      <div v-if="detail">
        <el-descriptions :column="2" border size="small">
          <el-descriptions-item label="租约号">{{ detail.id }}</el-descriptions-item>
          <el-descriptions-item label="状态">
            <el-tag v-if="statusKnown(detail.status)" :type="tagType(detail.status)">{{ statusLabel(detail.status) }}</el-tag>
            <span v-else>未知状态</span>
          </el-descriptions-item>
          <el-descriptions-item label="房源">{{ detail.houseTitle || detail.houseId }}</el-descriptions-item>
          <el-descriptions-item label="月租(元)"><MoneyText :fen="detail.moneyFen"></MoneyText></el-descriptions-item>
          <el-descriptions-item label="租客 ID">{{ detail.tenantId || '—' }}</el-descriptions-item>
          <el-descriptions-item label="房东 ID">{{ detail.landlordId || '—' }}</el-descriptions-item>
          <el-descriptions-item label="起租日">{{ detail.startDate || '—' }}</el-descriptions-item>
          <el-descriptions-item label="到期日">{{ detail.endDate || '—' }}</el-descriptions-item>
          <el-descriptions-item label="实际退租日">{{ detail.actualEndDate || '—' }}</el-descriptions-item>
          <el-descriptions-item label="创建时间">{{ detail.createTime || '—' }}</el-descriptions-item>
          <el-descriptions-item label="合同" :span="2">
            <el-link v-if="detail.contract" type="primary" :href="fileUrl(detail.contract)" target="_blank">
              查看合同
            </el-link>
            <span v-else>未上传</span>
          </el-descriptions-item>
          <el-descriptions-item label="可流转到" :span="2">
            {{ nextText(detail.allowedNext) }}
          </el-descriptions-item>
        </el-descriptions>
      </div>
      <div slot="footer">
        <el-button size="small" @click="detailVisible = false">关闭</el-button>
      </div>
    </el-dialog>

    <!-- 退租确认 -->
    <el-dialog title="退租确认" :visible.sync="terminateVisible" width="520px" :close-on-click-modal="false">
      <el-alert
        type="info"
        :closable="false"
        show-icon
        title="退租日必须在「起租日 ~ 今天」之间，确认后 30 天内租客可提交评价"
        style="margin-bottom: 12px"
      ></el-alert>
      <!-- [UI-18] rules 校验，错误定位到字段 -->
      <el-form ref="terminateForm" :model="terminateForm" :rules="terminateRules" label-width="110px" size="small">
        <el-form-item label="租约号">
          <span>{{ terminateForm.id }}</span>
        </el-form-item>
        <el-form-item label="实际退租日" prop="actualEndDate" required>
          <el-date-picker
            v-model="terminateForm.actualEndDate"
            type="date"
            value-format="yyyy-MM-dd"
            placeholder="选择日期"
            :picker-options="endDatePickerOptions"
            style="width: 100%"
          ></el-date-picker>
        </el-form-item>
        <el-form-item label="备注">
          <el-input type="textarea" :rows="2" :maxlength="255" v-model="terminateForm.reason"></el-input>
        </el-form-item>
      </el-form>
      <div slot="footer">
        <el-button size="small" @click="terminateVisible = false">取消</el-button>
        <el-button size="small" type="danger" :loading="acting" @click="submitTerminate">确认退租</el-button>
      </div>
    </el-dialog>
  </div>
</template>

<script>
import { v2, fen2yuan } from '../../network/v2';
import { onErr, enumLabel } from './common';
import { base } from '../../config';
import ListState from '../../components/ListState';
import MoneyText from '../../components/common/MoneyText';
import { LEASE_STATUSES, hasEnum } from '../../constants/enums';

/**把今天格式化成 yyyy-MM-dd（后端 terminate 要求 ≤ 今天） */
function today() {
  const d = new Date();
  const m = d.getMonth() + 1;
  const day = d.getDate();
  return d.getFullYear() + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day);
}

export default {
  name: 'LeaseManage',
  components: { ListState, MoneyText },
  data() {
    return {
      loading: false,
      loadErr: null,
      acting: false,
      actingId: '',
      status: '',
      keyword: '',
      allList: [],
      pageNo: 1,
      pageSize: 10,
      statuses: LEASE_STATUSES,
      detailVisible: false,
      detail: null,
      terminateVisible: false,
      terminateForm: { id: '', actualEndDate: today(), reason: '' },
      // [UI-18] 退租表单校验
      terminateRules: {
        actualEndDate: [{ required: true, message: '请选择实际退租日期', trigger: 'change' }]
      },
      endDatePickerOptions: {
        disabledDate: function (d) {
          return d.getTime() > Date.now();
        }
      }
    };
  },
  computed: {
    // 后端租约分页是内存分页（SQL LIMIT 200），这里再叠一层关键字过滤后本地分页，
    // 保证「按租约号/房源/租客过滤」不会因为分页而漏行
    filteredList() {
      const kw = (this.keyword || '').trim().toLowerCase();
      if (!kw) { return this.allList; }
      return this.allList.filter(function (row) {
        return [row.id, row.houseTitle, row.houseId, row.tenantId, row.landlordId]
          .some(function (v) { return String(v || '').toLowerCase().indexOf(kw) >= 0; });
      });
    },
    pagedList() {
      const start = (this.currentPage - 1) * this.pageSize;
      return this.filteredList.slice(start, start + this.pageSize);
    },
    total() {
      return this.filteredList.length;
    },
    pageCount() {
      return Math.max(1, Math.ceil(this.total / this.pageSize));
    },
    // 过滤后总数变少时把页码拉回最后一页，避免停在空页
    currentPage() {
      return Math.min(this.pageNo, this.pageCount);
    }
  },
  mounted() {
    this.loadList();
  },
  methods: {
    fen2yuan: fen2yuan,
    /**每次调用都重新读当前用户：优先 Vuex（可响应 Header 异步写入），再回落 localStorage */
    freshUser() {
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
    reload() {
      this.pageNo = 1;
      this.loadList();
    },
    /**关键字是本地过滤，点「查询」只需回到第 1 页 */
    search() {
      this.pageNo = 1;
    },
    resetSearch() {
      this.status = '';
      this.keyword = '';
      this.pageNo = 1;
      this.loadList();
    },
    onSizeChange(size) {
      this.pageSize = size;
      this.pageNo = 1;
    },
    onPageChange(p) {
      this.pageNo = p;
    },
    loadList() {
      this.loading = true;
      this.loadErr = null;
      const params = { pageNo: 1, pageSize: 50 };
      if (this.status) { params.status = this.status; }
      // 后端 SQL 上限 200 条、pageSize 上限 50，按页拉取直到取完（最多 4 页），
      // 否则本地关键字过滤会漏掉第 2 页以后的租约
      const self = this;
      const acc = [];
      const fetchPage = function (pageNo) {
        return v2.myLeases(Object.assign({}, params, { pageNo: pageNo, pageSize: 50 })).then(function (res) {
          const pageList = res.list || [];
          acc.push.apply(acc, pageList);
          const total = Number(res.count || 0);
          if (pageList.length === 50 && acc.length < total && pageNo < 4) {
            return fetchPage(pageNo + 1);
          }
          return acc;
        });
      };
      fetchPage(1).then(function (list) {
        self.allList = list;
      }).catch(function (err) {
        self.loadErr = (err === 'cancel' || err === 'close') ? null : err;
        self.onError(err);
      }).then(function () {
        self.loading = false;
      });
    },
    /**409（重复退租/状态已变更）：onErr 已弹警告，这里重拉列表 */
    reloadAfterConflict() {
      this.loadList();
    },
    openDetail(id) {
      v2.leaseDetail(id).then(function (res) {
        this.detail = res;
        this.detailVisible = true;
      }.bind(this)).catch(this.onError);
    },
    openTerminate(row) {
      this.terminateForm = { id: row.id, actualEndDate: today(), reason: '' };
      this.terminateVisible = true;
    },
    submitTerminate() {
      // [UI-18] rules 校验替代 toast 提示
      this.$refs.terminateForm.validate(valid => {
        if (valid) this.doTerminate();
      });
    },
    doTerminate() {
      this.acting = true;
      v2.terminateLease(this.terminateForm.id, {
        actualEndDate: this.terminateForm.actualEndDate,
        reason: this.terminateForm.reason || null
      }).then(function (res) {
        this.$message.success('已退租，评价窗口开放至 ' + (res.reviewWindowUntil || '—'));
        this.terminateVisible = false;
        this.loadList();
      }.bind(this)).catch(this.onError).then(function () {
        this.acting = false;
      }.bind(this));
    },
    onMoreCommand(cmd) {
      if (!cmd || !cmd.row) { return; }
      if (cmd.action === 'expire') {
        this.doExpire(cmd.row);
      } else if (cmd.action === 'cancel') {
        this.doCancel(cmd.row);
      }
    },
    doExpire(row) {
      this.$confirm('确认该租约已到期？到期后仍可做退租确认。', '标记到期', {
        confirmButtonText: '确认到期',
        cancelButtonText: '取消',
        type: 'warning'
      }).then(function () {
        this.actingId = row.id;
        return v2.expireLease(row.id, {});
      }.bind(this)).then(function () {
        this.$message.success('已标记为到期');
        this.loadList();
      }.bind(this)).catch(function (err) {
        // 用户点「取消」时 err 为 'cancel'，交给 onErr 过滤
        this.onError(err);
      }.bind(this)).then(function () {
        this.actingId = '';
      }.bind(this));
    },
    doCancel(row) {
      this.$prompt('请输入解约原因（必填，≤255 字）', '解约', {
        confirmButtonText: '确认解约',
        cancelButtonText: '取消',
        inputPattern: /\S+/,
        inputErrorMessage: '解约原因不能为空'
      }).then(function (r) {
        this.actingId = row.id;
        return v2.cancelLease(row.id, { reason: r.value });
      }.bind(this)).then(function () {
        this.$message.success('已解约');
        this.loadList();
      }.bind(this)).catch(function (err) {
        this.onError(err);
      }.bind(this)).then(function () {
        this.actingId = '';
      }.bind(this));
    },
    /**allowedNext 由后端状态机给出，前端只按它决定按钮可用性 */
    canTransit(row, target) {
      return !!(row && row.allowedNext && row.allowedNext.indexOf(target) >= 0);
    },
    /**到期只能房东本人或管理员操作（后端 LeaseService.expire 的角色红线） */
    canMarkExpire(row) {
      const user = this.freshUser();
      const meId = String(user.id || '');
      const admin = Number(user.role) === 2;
      return admin || (row.landlordId && String(row.landlordId) === meId);
    },
    statusLabel(s) {
      return enumLabel(this.statuses, s);
    },
    /**枚举里没有该值时要显示「未知状态」，而不是把后端数字原样当标签 */
    statusKnown(s) {
      return hasEnum(this.statuses, s);
    },
    /**租期展示：任一端缺失都不拼出「~」这种半截文本 */
    periodText(row) {
      const start = (row && row.startDate) || '';
      const end = (row && row.endDate) || '';
      if (!start && !end) { return '—'; }
      return (start || '—') + ' ~ ' + (end || '未设置');
    },
    /**
     * [SORT-01] 距到期天数。后端下发的 endDate 已格式化为 yyyy-MM-dd，
     * 这里统一按「当天 00:00」比较，避免时分秒把 30 天算成 29 天。
     * 返回 null 表示没有可用的到期日。
     */
    daysToEnd(row) {
      if (!row || !row.endDate) { return null; }
      const end = new Date(row.endDate + 'T00:00:00');
      if (isNaN(end.getTime())) { return null; }
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      return Math.round((end - today) / 86400000);
    },
    expiringSoon(row) {
      const d = this.daysToEnd(row);
      return row && row.status === 'ACTIVE' && d !== null && d >= 0 && d <= 30;
    },
    tagType(s) {
      if (s === 'ACTIVE') { return 'success'; }
      if (s === 'EXPIRED') { return 'warning'; }
      if (s === 'TERMINATED') { return 'info'; }
      if (s === 'CANCELLED') { return 'danger'; }
      return '';
    },
    nextText(list) {
      if (!list || !list.length) { return '终态，不可再流转'; }
      return list.map(this.statusLabel).join(' / ');
    },
    shortId(id) {
      const s = String(id || '');
      return s.length > 12 ? s.slice(0, 8) + '…' : (s || '—');
    },
    /**[FIX-id] 姓名优先；缺姓名时明确标成「编号 xxx」，不让主键冒充业务名 */
    person(name, id) {
      if (name) { return name; }
      if (!id) { return '—'; }
      return '编号 ' + this.shortId(id);
    },
    fileUrl(url) {
      if (!url) { return ''; }
      if (/^http(s)?:\/\//.test(url)) { return url; }
      if (url.indexOf('/images/') === 0) { return base.baseUrl + url; }
      return base.picLocal + url;
    },
    onError(err) {
      onErr(this, err, 'lease');
    }
  }
};
</script>

<style scoped>
.v2-page {
  padding: 0;
}
/* 合并列副行（租客/房东、租期退租日期） */
.cell-sub {
  margin-top: 2px;
  font-size: var(--font-caption);
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* [SORT-01] 到期提醒换行贴在状态标签下方，不与状态标签挤同一行 */
.expire-tag {
  margin-top: 4px;
  margin-left: 0;
}
/* [UI-P1-9] 操作列内部布局：一行放齐，不再换行撑高整行 */
.op-cell {
  display: flex;
  align-items: center;
  gap: 6px;
}
.op-link {
  padding: 0 2px;
}
.op-more {
  padding-left: 6px;
  padding-right: 6px;
}
.page-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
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
.filter-bar {
  margin-bottom: var(--space-2);
}
</style>
