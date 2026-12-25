<template>
  <div class="rentApply">
    <!-- 统一页面头：标题 + 一句话说明（样式在 App.vue 全局 .page-head） -->
    <div class="page-head">
      <div>
        <div class="page-title">租房申请</div>
        <div class="page-sub">租客提交的租房申请，通过时押金由系统按房源自动计算</div>
      </div>
    </div>

    <el-tabs type="card" @edit="handleTabsEdit" v-model="tableTabsValue">
      <el-tab-pane label="租房申请列表" name="rentApplyList">
        <!--查询表单-->
        <el-form
          :inline="true"
          :model="findRentApply"
          class="findLookApply"
          size="mini"
        >
          <!-- [docs61-2.3] 状态筛选：工作台「待审核申请」深链 ?state=0 落地即筛好 -->
          <el-form-item label="状态">
            <el-select
              v-model="findRentApply.state"
              placeholder="全部状态"
              clearable
              style="width: 130px;"
              @change="rebuildRows"
            >
              <el-option label="申请中" :value="0"></el-option>
              <el-option label="申请通过" :value="1"></el-option>
              <el-option label="申请拒绝" :value="2"></el-option>
              <el-option label="押金已支付" :value="3"></el-option>
              <el-option label="押金未支付" :value="4"></el-option>
              <el-option label="已结束" :value="5"></el-option>
            </el-select>
          </el-form-item>
          <el-form-item label="申请时间">
            <!--申请时间区间由前端过滤（后端 ApplyRentDao 的区间条件写错列名，传后端会 500）-->
            <el-date-picker
              v-model="findRentApply.applyDate"
              type="daterange"
              range-separator="至"
              start-placeholder="开始日期"
              end-placeholder="结束日期"
              value-format="yyyy-MM-dd HH:mm:ss"
            >
            </el-date-picker>
          </el-form-item>
          <el-button
            type="primary"
            size="mini"
            @click="findRentApplyByCondition"
            >查询</el-button
          >
        </el-form>
        <ListState
          :loading="loading"
          :error="loadErr"
          :empty="!loading && !loadErr && rentApplyList.length === 0"
          empty-text="暂无租房申请"
          @retry="findRentApplyByCondition"
        >
        <el-table
          :data="rentApplyList"
          :row-class-name="tableRowClassName"
          style="width: 100%;"
        >
          <el-table-column type="index" label="序号" :index="i => (rentApplyPage.pageNo - 1) * rentApplyPage.pageSize + i + 1"></el-table-column>
          <!-- [P2-05] 展示可读信息（姓名 + 脱敏手机号），id 收进 tooltip，不再裸奔 -->
          <el-table-column
            prop="applyUserName"
            label="申请人"
            sortable
            show-overflow-tooltip
          >
            <template v-slot="scope">
              <span>{{ scope.row.applyUserName || "未知用户" }}</span>
              <span v-if="scope.row.applyUserMobile" class="sub-text">{{ scope.row.applyUserMobile }}</span>
            </template>
          </el-table-column>
          <el-table-column
            prop="houseAddress"
            label="房源地址"
            show-overflow-tooltip
          >
            <template v-slot="scope">
              <span>{{ scope.row.houseAddress || "未知房源" }}</span>
            </template>
          </el-table-column>
          <el-table-column
            prop="startTime"
            label="租房开始时间"
          ></el-table-column>
          <el-table-column prop="state" label="申请状态" sortable>
            <template v-slot="scope">
              <el-tag v-if="scope.row.state == 0">申请中</el-tag>
              <el-tag v-if="scope.row.state == 1" type="success"
                >申请通过</el-tag
              >
              <el-tag v-if="scope.row.state == 2" type="danger"
                >申请拒绝</el-tag
              >
              <el-tag v-if="scope.row.state == 3" type="success"
                >押金已支付</el-tag
              >
              <el-tag v-if="scope.row.state == 4" type="danger"
                >押金未支付</el-tag
              >
              <el-tag v-if="scope.row.state == 5" type="info">已结束</el-tag>
            </template>
          </el-table-column>
          <el-table-column
            prop="deposit"
            label="押金"
            sortable
          ></el-table-column>
          <!-- 上面已有「申请人」列（applyUserName），这里展示的是记录创建人，避免同名列重复且第二列全空 -->
          <el-table-column prop="createBy" label="创建人">
            <template v-slot="scope">
              {{ scope.row.createBy == null ? "" : scope.row.createBy.name }}
            </template>
          </el-table-column>

          <el-table-column
            prop="createDate"
            label="创建时间"
            sortable
          ></el-table-column>
          <el-table-column label="操作" width="130px">
            <template v-slot="scope">
              <!-- [UI-16] icon-only 按钮补 title + 行级 loading -->
              <el-button
                size="mini"
                type="primary"
                icon="el-icon-edit"
                title="处理/查看"
                @click="edit(scope.row)"
              ></el-button>
              <el-button
                size="mini"
                type="warning"
                icon="el-icon-delete"
                title="删除"
                :loading="deletingId === scope.row.id"
                @click="deleteApply(scope.row.id)"
              ></el-button>
            </template>
          </el-table-column>
        </el-table>
        </ListState>
        <el-pagination
          @size-change="sizeChange"
          @current-change="currentChange"
          @prev-click="prevClick"
          @next-click="nextClick"
          background
          layout="total,sizes,prev, pager, next"
          :page-sizes="[10, 20, 30, 40]"
          :page-size="rentApplyPage.pageSize"
          :current-page="rentApplyPage.pageNo"
          :total="rentApplyPage.count"
        ></el-pagination>
      </el-tab-pane>
      <el-tab-pane
        v-for="item in tabList"
        :label="item.title"
        :name="item.name"
        :key="item.name"
        closable
      >
        <ApplyDetailPanel
          :key="handleApply.id || 'apply-detail'"
          :apply="handleApply"
          :user="applyUser"
          :pic-local="picLocal"
          :can-approve="canApprove"
          :busy="submitting"
          @approve="adoptApply"
          @reject="refuseApply"
          @back="backToList"
        />
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<script>
import { base } from "../../config";
import { baseMessage } from "../../network/message";
import { applyLocalPage, FULL_FETCH_SIZE } from "../../utils/page";
import { submitOnce } from "../../utils/submit";
import ListState from "../../components/ListState";
import ApplyDetailPanel from "./ApplyDetailPanel";

export default {
  name: "RentHouseApply",
  components: { ListState, ApplyDetailPanel },
  data() {
    return {
      picLocal: base.picLocal,
      // [P1-09] 审批请求在途标记（按钮 loading + 防重）
      submitting: false,
      // [UI-16] 行级删除 loading
      deletingId: "",
      loading: false,
      loadErr: null,
      tableTabsValue: "rentApplyList",
      rentApplyList: [],
      rentApplyPage: {
        pageNo: 1,
        pageSize: 10,
        count: 0
      },
      //状态/时间在前端过滤，故按 FULL_FETCH_SIZE 整批取回后本地切页（见 utils/page.js）
      allRows: [],
      //服务端返回的原始全量：状态 / 时间两个本地筛选都从它重算，避免互相覆盖
      rawRows: [],
      findRentApply: {
        applyDate: "",
        state: ""
      },
      tabList: [],
      handleApply: {},
      applyUser: {}
    };
  },
  computed: {
    //登录用户：优先 Vuex（Header 异步拿到用户后会 commit，能触发重渲染），再回落 localStorage
    loginUser() {
      return this.getLoginUser() || {};
    },
    //租客(0)看不到审批按钮（通过/拒绝、设置押金），房东(1)/管理员(2)才可以
    canApprove() {
      const role = Number(this.loginUser.role);
      return role === 1 || role === 2;
    }
  },
  methods: {
    //读取登录信息：localStorage 里可能没有 loginData，也可能不是合法 JSON
    getLoginUser() {
      const storeUser = (this.$store && this.$store.state.user) || {};
      if (storeUser && storeUser.id) {
        return storeUser;
      }
      try {
        const loginData = JSON.parse(localStorage.getItem("loginData") || "{}");
        if (loginData && loginData.id) {
          return loginData;
        }
        return null;
      } catch (e) {
        return null;
      }
    },
    sizeChange(val) {
      this.rentApplyPage.pageSize = val;
      this.rentApplyPage.pageNo = 1;
      //整批数据已在前端（见 findRentApplyByCondition 的 [A-P1] 注释），这里只本地切页
      applyLocalPage(this, {
        all: this.allRows,
        page: this.rentApplyPage,
        listKey: "rentApplyList"
      });
    },
    currentChange(val) {
      this.rentApplyPage.pageNo = val;
      applyLocalPage(this, {
        all: this.allRows,
        page: this.rentApplyPage,
        listKey: "rentApplyList"
      });
    },
    prevClick(val) {},
    nextClick(val) {},
    handleTabsEdit(targetName, action) {
      if (action === "remove") {
        this.tabList = [];
        this.tableTabsValue = "rentApplyList";
        this.findRentApplyByCondition();
      }
    },
    //详情页左上角“返回列表”，不重新请求接口，保留当前筛选与分页
    backToList() {
      this.tabList = [];
      this.tableTabsValue = "rentApplyList";
    },
    tableRowClassName({ row, rowIndex }) {
      let index = rowIndex;
      if (index % 2 == 0) {
        return "warning-row";
      } else {
        return "warning-col";
      }
    },
    //daterange 只选到“日”，结束日期补到当天 23:59:59，否则会漏掉当天数据
    formatApplyDate(value) {
      if (!value || value.length !== 2 || !value[0] || !value[1]) {
        return null;
      }
      return {
        startTime: value[0],
        endTime: value[1].replace(/ 00:00:00$/, " 23:59:59")
      };
    },
    findRentApplyByCondition() {
      //后端没有 condition 模糊查询分支，这里不再提交该字段
      // [A-P1] 状态与申请时间两个筛选都在前端算（后端区间条件用的是不存在的 a.createDate，
      // 传了会 500），而服务端 LIMIT 与前端过滤全量互斥，因此这里按 FULL_FETCH_SIZE 整批取回，
      // 再在前端过滤 + 本地切页；只取 pageSize 行会让筛选只在当前页生效。
      let params = {
        pageNo: 1,
        pageSize: FULL_FETCH_SIZE
      };
      // 申请时间区间改为前端过滤：
      // ApplyRentDao.xml 的区间条件是 `and a.createDate between ...`，而表里只有 create_time 列，
      // 一旦把 startTimeApply/endTimeApply 传给后端就会 SQL 报错（Unknown column 'a.createDate'）。
      // 前端按 createDate 过滤即可，逻辑等价且不会 500。
      //向后端发送请求，查询数据
      this.loading = true;
      this.loadErr = null;
      this.$network
        .findRentApplyPage(params)
        .then(res => {
          if (!res.data || res.data.code != "200") {
            this.loadErr = new Error((res.data && res.data.message) || "租房申请列表获取失败");
            return;
          }
          //落地整批行，再按时间 + 状态过滤 + 本地切页（[A-P1]）
          this.rawRows = (res.data.data && res.data.data.list) || [];
          this.rebuildRows();
        })
        .catch(err => {
          console.log(err);
          this.loadErr = err || new Error("租房申请列表获取失败");
        })
        .then(() => {
          this.loading = false;
        });
    },
    /**[docs61-2.3] 两个本地筛选（状态 + 时间）都从 rawRows 重算，筛选变化不重新请求 */
    rebuildRows() {
      this.allRows = this.filterState(this.filterByApplyDate(this.rawRows));
      this.rentApplyPage.pageNo = 1;
      applyLocalPage(this, {
        all: this.allRows,
        page: this.rentApplyPage,
        listKey: "rentApplyList"
      });
    },
    /**状态筛选：'' 表示全部；后端 state 是数字，这里按字符串比较兼容 URL 回填 */
    filterState(list) {
      const st = this.findRentApply.state;
      if (st === "" || st === null || st === undefined) {
        return list;
      }
      return (list || []).filter(row => String(row.state) === String(st));
    },
    /**按申请时间区间（yyyy-MM-dd HH:mm:ss 字符串）过滤，区间为空时不过滤 */
    filterByApplyDate(list) {
      const applyDate = this.formatApplyDate(this.findRentApply.applyDate);
      if (!applyDate) {
        return list;
      }
      const start = new Date(applyDate.startTime).getTime();
      const end = new Date(applyDate.endTime).getTime();
      return (list || []).filter(row => {
        if (!row.createDate) {
          return false;
        }
        const t = new Date(String(row.createDate).replace(/-/g, "/")).getTime();
        if (isNaN(t)) {
          return true;
        }
        return t >= start && t <= end;
      });
    },
    edit(row) {
      //修改数据
      this.tabList = [
        {
          title: "申请详情",
          name: "applyDetail"
        }
      ];
      this.tableTabsValue = "applyDetail";
      this.handleApply = row;
      //先清空上一个申请人的数据，避免查询失败时沿用旧值
      this.applyUser = {};
      //想后端发送请求，把申请人的信息查询出来
      let params = {
        id: row.applyUserId
      };
      this.$network
        .getUser(params)
        .then(res => {
          //查询失败时 applyUser 可能为空，后面发消息前还要再判空
          this.applyUser = (res.data && res.data.data) || {};
          //如果是状态为3或4，那么在房东点击过后将这条申请的状态变为已结束
          if (row.state == 3 || row.state == 4) {
            //如果是房东点击的，才将状态变为已结束，否则就不改变状态
            const loginUser = this.getLoginUser();
            //houseResource / createBy 都可能为空，先取值再判断，避免 TypeError
            const houseOwnerId =
              row.houseResource && row.houseResource.createBy
                ? row.houseResource.createBy.id
                : "";
            if (loginUser && houseOwnerId && houseOwnerId == loginUser.id) {
              //如果两个用户相同，向后端发送信息，修改申请状态
              let params = {
                id: row.id,
                state: 5
              };
              this.$network
                .saveRentApply(params)
                .then(res => {})
                .catch(err => {
                  console.log(err);
                });
            }
          }
        })
        .catch(err => {
          console.log(err);
        });
    },
    deleteApply(id) {
      //删除数据
      this.$confirm("确定删除这条申请记录吗", "提示", {
        confirmButtonText: "确定",
        cancelButtonText: "取消",
        type: "warning"
      })
        .then(res => {
          //向后端发送请求，删除这条申请记录
          let params = {
            id: id
          };
          this.deletingId = id;
          this.$network
            .deleteRentApply(params)
            .then(response => {
              this.deletingId = "";
              if (response.data && response.data.code == "200") {
                this.$message({
                  message: "删除成功",
                  type: "success"
                });
                this.findRentApplyByCondition();
              } else {
                this.$message({
                  message: "删除失败",
                  type: "error"
                });
              }
            })
            .catch(err => {
              this.deletingId = "";
              console.log(err);
            });
        })
        .catch(() => {
          this.$message({
            type: "info",
            message: "已取消删除"
          });
        });
    },
    //向申请人发送消息：applyUser 查询失败时 receiverId 为空，只提示、不抛异常
    sendApplyMessage(title, text) {
      const receiverId =
        this.applyUser && this.applyUser.id ? this.applyUser.id : "";
      if (!receiverId) {
        this.$message({
          type: "warning",
          message: "未获取到申请人信息，消息未发送"
        });
        return;
      }
      let params = {
        receiverType: "0",
        receiverId: receiverId,
        title: title,
        text: text,
        state: 0
      };
      //向后端发送请求，增加消息
      this.$network.addMessage(params).catch(err => {
        console.log(err);
      });
    },
    //通过申请
    // [P0-07] 押金改由服务端按房源计算（整租=月租，合租=月租/人数），前端不再提交金额；
    // [P1-09] 通过也补确认框，与「驳回」保持一致
    adoptApply() {
      if (!this.canApprove) {
        this.$message({
          type: "warning",
          message: "只有房东或管理员可以审批申请"
        });
        return;
      }
      this.$confirm("确定通过这条租房申请吗？通过后押金由系统按房源计算。", "提示", {
        confirmButtonText: "确定",
        cancelButtonText: "取消",
        type: "warning"
      })
        .then(() => {
          // [P1-09] 防重复提交：双击/慢网络只发一次
          this.submitting = true;
          return submitOnce(this, "approve", () => this.$network.approveRentApply(this.handleApply.id));
        })
        .then(response => {
          this.submitting = false;
          return response;
        })
        .then(response => {
          if (!response.data || response.data.code != "200") {
            this.$message({
              message: (response.data && response.data.message) || "操作失败，请稍后重试",
              type: "error"
            });
            return;
          }
          const deposit = response.data.data;
          this.$message({
            message: deposit == null ? "操作成功" : "操作成功，押金 " + deposit + " 元",
            type: "success"
          });
          //向租户发送租房申请通过的消息
          this.sendApplyMessage("租房申请通过", baseMessage.rentApplyAdopt());
          //退出标签页
          this.tableTabsValue = "rentApplyList";
          this.tabList = [];
          //重新查询列表数据
          this.findRentApplyByCondition();
        })
        .catch(err => {
          if (err === "cancel" || err === "close") {
            this.$message({ type: "info", message: "已取消操作" });
            return;
          }
          console.log(err);
          this.$message({ message: "操作失败，请稍后重试", type: "error" });
        });
    },
    //拒绝申请
    refuseApply() {
      if (!this.canApprove) {
        this.$message({
          type: "warning",
          message: "只有房东或管理员可以审批申请"
        });
        return;
      }
      // [UI-08] 驳回从 $confirm 改 $prompt：原因必填、≤100 字，字段名走跨线契约 rejectReason
      this.$prompt("请填写拒绝原因，租客可见", "拒绝申请", {
        confirmButtonText: "确定",
        cancelButtonText: "取消",
        inputType: "textarea",
        inputPlaceholder: "例如：该房源已租出",
        inputValidator: val => {
          const text = (val || "").trim();
          if (!text) { return "请填写拒绝原因"; }
          if (text.length > 100) { return "拒绝原因不能超过 100 字"; }
          return true;
        }
      })
        .then(value => {
          const reason = (value.value || "").trim();
          // [P0-07] 驳回改走独立端点；[P1-09] 防重
          this.submitting = true;
          return submitOnce(this, "reject", () => this.$network.rejectRentApply(this.handleApply.id, reason))
            .then(response => {
              this.submitting = false;
              return response;
            })
            .then(response => {
              //保存失败时不能再给租客发“未通过”消息
              if (!response.data || response.data.code != "200") {
                this.$message({
                  message: "操作失败，请稍后重试",
                  type: "error"
                });
                return;
              }
              this.$message({
                message: "操作成功",
                type: "success"
              });
              //向租户发送租房申请未通过的消息
              this.sendApplyMessage(
                "租房申请未通过",
                baseMessage.rentApplyNotAdopt()
              );
              //退出标签页
              this.tableTabsValue = "rentApplyList";
              this.tabList = [];
              //重新查询列表数据
              this.findRentApplyByCondition();
            })
            .catch(err => {
              console.log(err);
              this.$message({
                message: "操作失败，请稍后重试",
                type: "error"
              });
            });
        })
        .catch(() => {
          //点“取消”时 $confirm 会 reject，这里必须吃掉，避免未处理的 Promise
          this.$message({
            type: "info",
            message: "已取消操作"
          });
        });
    }
  },
  created() {
    // [docs61-2.3] 工作台待办深链 ?state=0：落地先把筛选回填，再首屏加载
    const q = (this.$route && this.$route.query) || {};
    if (q.state !== undefined && q.state !== "") {
      this.findRentApply.state = Number(q.state);
    }
  },
  beforeMount() {
    //加载初始数据
    this.findRentApplyByCondition();
  }
};
</script>

<style scoped>
.rentApply {
  min-height: calc(100vh - 100px);
  padding: 4px 0 24px;
  background: var(--bg-subtle);
}

/* 详情 tab 去掉卡片边框，让内容自己组成 1200px 栅格 */
.rentApply /deep/ .el-tabs--card > .el-tabs__header {
  border-bottom: 0;
  margin-bottom: 12px;
}
.rentApply /deep/ .el-tabs--card > .el-tabs__header .el-tabs__nav {
  border: 0;
  border-radius: var(--radius-card);
  background: var(--bg-card);
  box-shadow: var(--shadow-card);
  overflow: hidden;
}
.rentApply /deep/ .el-tabs--card > .el-tabs__header .el-tabs__item {
  height: 42px;
  line-height: 42px;
  border-left: 0;
  color: var(--text-secondary);
  font-size: var(--font-sm);
}
.rentApply /deep/ .el-tabs--card > .el-tabs__header .el-tabs__item.is-active {
  color: var(--brand-primary);
  background: var(--brand-primary-soft);
}

/* [P2-05] 列表次要信息行（脱敏手机号） */
.sub-text {
  display: inline-block;
  margin-left: 6px;
  font-size: var(--font-caption);
  color: var(--text-muted);
}
</style>
