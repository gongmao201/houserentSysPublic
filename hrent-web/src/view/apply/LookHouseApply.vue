<template>
  <div class="lookHouseApply">
    <!-- 统一页面头：标题 + 一句话说明（样式在 App.vue 全局 .page-head） -->
    <div class="page-head">
      <div>
        <div class="page-title">看房申请</div>
        <div class="page-sub">租客预约看房的申请列表，通过或驳回后会通知租客</div>
      </div>
    </div>

    <el-tabs type="card" @edit="handleTabsEdit" v-model="tableTabsValue">
      <el-tab-pane label="看房申请列表" name="lookHouseApplyList">
        <el-form
          :inline="true"
          :model="findLookApply"
          class="findLookApply"
          size="mini"
        >
          <el-form-item label="申请时间">
            <!--后端 ApplyView.startTime/endTime 没有 @DateTimeFormat，必须提交字符串-->
            <el-date-picker
              v-model="findLookApply.applyDate"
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
            @click="findLookApplyByCondition"
            >查询</el-button
          >
        </el-form>
        <!--申请列表-->
        <div class="applyList">
          <ListState
            :loading="loading"
            :error="loadErr"
            :empty="!loading && !loadErr && applyList.length === 0"
            empty-text="暂无看房申请"
            @retry="findLookApplyByCondition"
          >
          <el-table
            :data="applyList"
            :row-class-name="tableRowClassName"
            style="width: 100%;"
          >
            <el-table-column type="index" label="序号" :index="i => (lookApplyPage.pageNo - 1) * lookApplyPage.pageSize + i + 1"></el-table-column>
            <!-- [P2-05] 展示可读信息（姓名 + 脱敏手机号），替代裸 UUID -->
            <el-table-column
              prop="applyUserName"
              label="申请人"
              sortable
              width="160px"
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
              width="180px"
              show-overflow-tooltip
            >
              <template v-slot="scope">
                <span>{{ scope.row.houseAddress || "未知房源" }}</span>
              </template>
            </el-table-column>
            <el-table-column
              prop="viewTime"
              label="看房时间"
              sortable
            ></el-table-column>
            <el-table-column
              prop="viewTimeRe"
              label="重新选择的时间"
              sortable
            ></el-table-column>
            <el-table-column prop="state" label="状态" sortable>
              <template v-slot="scope">
                <el-tag v-if="scope.row.state == 0">申请中</el-tag>
                <el-tag v-if="scope.row.state == 1" type="success"
                  >申请通过</el-tag
                >
                <el-tag v-if="scope.row.state == 2">申请另选时间</el-tag>
                <el-tag v-if="scope.row.state == 3" type="danger"
                  >申请拒绝</el-tag
                >
                <el-tag v-if="scope.row.state == 4" type="danger"
                  >申请另选时间拒绝</el-tag
                >
                <el-tag v-if="scope.row.state == 5" type="info">已结束</el-tag>
                <el-tag v-if="scope.row.state == 6" type="danger"
                  >申请另选时间通过</el-tag
                >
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
            :page-size="lookApplyPage.pageSize"
            :current-page="lookApplyPage.pageNo"
            :total="lookApplyPage.count"
          ></el-pagination>
        </div>
      </el-tab-pane>
      <el-tab-pane
        v-for="item in tabList"
        :label="item.title"
        :name="item.name"
        :key="item.name"
        closable
      >
        <div class="applyDetail">
          <el-carousel :interval="4000" type="card" height="400px">
            <el-carousel-item
              v-for="item in handleApply.houseResource.picList"
              :key="item.id"
            >
              <img :src="picLocal + item.url" width="400" height="320" />
            </el-carousel-item>
          </el-carousel>
          <div class="house">
            <div class="houseInfoTitle"><span>房屋信息</span></div>
            <div>
              <span class="houseMoney">{{
                handleApply.houseResource.money
              }}</span
              >元/月
            </div>
            <el-divider></el-divider>
            <div class="houseInfoContent">
              <el-row :gutter="30">
                <el-col :span="6"
                  >所在地区：{{
                    handleApply.houseResource.province +
                      handleApply.houseResource.city +
                      handleApply.houseResource.county
                  }}</el-col
                >
                <el-col :span="6"
                  >地址：{{ handleApply.houseResource.address }}</el-col
                >
                <el-col :span="6"
                  >面积：{{ handleApply.houseResource.area }}平方米</el-col
                >
                <el-col :span="6"
                  >户型：{{ handleApply.houseResource.houseType }}</el-col
                >
              </el-row>
              <el-row :gutter="30">
                <el-col :span="6"
                  >层数：{{ handleApply.houseResource.floor }}</el-col
                >
                <el-col :span="6"
                  >修建时间：{{ handleApply.houseResource.buildTime }}</el-col
                >
                <el-col :span="6"></el-col>
                <el-col :span="6"></el-col>
              </el-row>
            </div>
            <el-divider></el-divider>
            <div class="houseInfoDescribe">
              <div class="describeTitle">
                <span>房源描述</span>
              </div>
              <div class="describeContent">
                <span>{{ handleApply.houseResource.describe }}</span>
              </div>
            </div>
          </div>
          <el-divider></el-divider>
          <div class="apply">
            <div class="applyTitle">申请详情</div>
            <el-divider></el-divider>
            <div class="applyFirst">
              <div class="applyUser">
                <div class="applyUserTitle">申请人</div>
                <div class="applyUserContent">
                  <el-card :body-style="{ padding: '0px' }" class="userCard">
                    <div class="infoOut">
                      <!-- <img
                        :src="baseUrl + applyUser.headUrl"
                        class="userHead"
                      /> -->
                      <div class="infoDetail">
                        <el-row :gutter="20" style="margin-top: 10px">
                          <el-col :span="12"
                            ><div class="userName">
                              {{ applyUser.name }}
                            </div></el-col
                          >
                          <el-col :span="12"
                            ><div>
                              {{ applyUser.sex == 0 ? "男" : "女" }}
                            </div></el-col
                          >
                        </el-row>
                        <div class="birthday">{{ applyUser.birthday }}</div>
                        <div class="mobile">手机号：{{ applyUser.mobile }}</div>
                        <div class="email" v-if="applyUser.email">
                          邮箱：{{ applyUser.email }}
                        </div>
                      </div>
                    </div>
                  </el-card>
                </div>
              </div>
              <div class="detail">
                <div class="detailTitle">详情信息</div>
                <div class="detailContent">
                  <el-card
                    :body-style="{ padding: '0px' }"
                    class="applyDetailCard"
                    style="text-align: left"
                  >
                    <div style="margin-left: 20px;margin-top: 10px">
                      创建时间：{{ handleApply.createDate }}
                    </div>
                    <div style="margin-left: 20px;margin-top: 10px">
                      预约看房时间：{{ handleApply.viewTime }}
                    </div>
                    <div
                      style="margin-left: 20px;margin-top: 10px"
                      v-if="handleApply.viewTimeRe"
                    >
                      重新预约时间：{{ handleApply.viewTimeRe }}
                    </div>
                    <div>
                      <el-tag v-if="handleApply.state == 0" class="tag"
                        >申请中</el-tag
                      >
                      <el-tag
                        v-if="handleApply.state == 1"
                        type="success"
                        class="tag"
                        >申请通过</el-tag
                      >
                      <el-tag v-if="handleApply.state == 2" class="tag"
                        >申请另选时间</el-tag
                      >
                      <el-tag
                        v-if="handleApply.state == 3"
                        type="danger"
                        class="tag"
                        >申请拒绝</el-tag
                      >
                      <el-tag
                        v-if="handleApply.state == 4"
                        type="danger"
                        class="tag"
                        >申请另选时间拒绝</el-tag
                      >
                      <el-tag
                        v-if="handleApply.state == 5"
                        type="info"
                        class="tag"
                        >已结束</el-tag
                      >
                      <el-tag
                        v-if="handleApply.state == 6"
                        type="success"
                        class="tag"
                        >申请另选时间通过</el-tag
                      >
                    </div>
                    <!-- [UI-08] 拒绝原因：历史数据为 null 不显示 -->
                    <div class="reject-reason" v-if="handleApply.rejectReason">
                      拒绝原因：{{ handleApply.rejectReason }}
                    </div>
                    <div class="funBtn" v-if="canApprove">
                      <el-button
                        type="primary"
                        v-if="handleApply.state == 0"
                        size="mini"
                        :loading="submitting"
                        @click="adoptApply"
                        >通过申请</el-button
                      >
                      <el-button
                        type="primary"
                        v-if="handleApply.state == 0"
                        size="mini"
                        :loading="submitting"
                        @click="chooseOtherTime"
                        >另选时间</el-button
                      >
                      <el-button
                        type="primary"
                        v-if="handleApply.state == 0"
                        size="mini"
                        :loading="submitting"
                        @click="refuseApply"
                        >拒绝申请</el-button
                      >
                    </div>
                  </el-card>
                </div>
              </div>
            </div>
          </div>
          <el-dialog title="选择时间" :visible.sync="chooseTimeVisible">
            <el-form :model="chooseTimeForm">
              <el-form-item label="再次选择的日期">
                <el-date-picker
                  v-model="chooseTimeForm.date"
                  type="date"
                  placeholder="再次选择的日期"
                  format="yyyy 年 MM 月 dd 日"
                  value-format="yyyy-MM-dd"
                ></el-date-picker>
              </el-form-item>
              <el-form-item label="再次选择的时间">
                <el-time-select
                  v-model="chooseTimeForm.time"
                  :picker-options="{
                    start: '09:00',
                    step: '00:15',
                    end: '20:30'
                  }"
                  placeholder="再次选择的时间"
                >
                </el-time-select>
              </el-form-item>

              <el-form-item label="原因">
                <el-input
                  v-model="chooseTimeForm.remake"
                  autocomplete="off"
                ></el-input>
              </el-form-item>
            </el-form>
            <div slot="footer" class="dialog-footer">
              <el-button @click="chooseTimeVisible = false">取 消</el-button>
              <el-button type="primary" @click="submitChoose">确 定</el-button>
            </div>
          </el-dialog>
        </div>
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<script>
import { base } from "../../config";
import { baseMessage } from "../../network/message";
import { applyPage } from "../../utils/page";
import ListState from "../../components/ListState";

export default {
  name: "LookHouseApply",
  components: { ListState },
  data() {
    return {
      baseUrl: base.picLocal,
      dialogVisible: false,
      picLocal: base.picLocal,
      loading: false,
      loadErr: null,
      tableTabsValue: "lookHouseApplyList",
      tabList: [],
      //登录用户（{id, role}）：审批类操作只对房东(1)和管理员(2)开放
      findLookApply: {
        applyDate: ""
      },
      lookApplyPage: {
        pageNo: 1,
        pageSize: 10,
        count: 0
      },
      //后端 findPage 返回的行（服务端分页时即当前页），保留下来供本地模式兜底
      allRows: [],
      serverCount: 0,
      applyList: [],
      handleApply: {},
      applyUser: {},
      chooseTimeVisible: false,
      // [UI-14] 审批按钮在途标记，防连点
      submitting: false,
      // [UI-16] 行级删除 loading
      deletingId: "",
      chooseTimeForm: {
        remake: "",
        date: "",
        time: ""
      }
    };
  },
  computed: {
    //登录用户：优先 Vuex（Header 异步拿到用户后会 commit，能触发重渲染），再回落 localStorage
    loginUser() {
      return this.getLoginUser() || {};
    },
    //租客(0)看不到审批按钮，房东(1)/管理员(2)才可以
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
      this.lookApplyPage.pageSize = val;
      this.lookApplyPage.pageNo = 1;
      // [A-P1] 服务端已分页时，下一页的数据不在手上，必须重新请求
      if (this.lookApplyPage.serverPaged) {
        this.findLookApplyByCondition({ keepPage: true });
        return;
      }
      this.applyLookPage();
    },
    currentChange(val) {
      this.lookApplyPage.pageNo = val;
      if (this.lookApplyPage.serverPaged) {
        this.findLookApplyByCondition({ keepPage: true });
        return;
      }
      this.applyLookPage();
    },
    // [A-P1] 双模式：后端已 SQL 分页时直接用后端 count；仍是全量返回时本地切页
    applyLookPage() {
      applyPage(this, {
        all: this.allRows,
        count: this.serverCount,
        page: this.lookApplyPage,
        listKey: "applyList"
      });
    },
    prevClick(val) {},
    nextClick(val) {},
    handleTabsEdit(targetName, action) {
      if (action === "remove") {
        this.tabList = [];
        this.tableTabsValue = "lookHouseApplyList";
        this.findLookApplyByCondition();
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
    findLookApplyByCondition(opts) {
      //默认回第 1 页（查询/处理后），只有翻页保留当前页码
      if (!(opts && opts.keepPage)) {
        this.lookApplyPage.pageNo = 1;
      }
      //参数：后端没有 condition 模糊查询分支，这里不再提交该字段
      let params = {
        pageNo: this.lookApplyPage.pageNo,
        pageSize: this.lookApplyPage.pageSize
      };
      //日期按 yyyy-MM-dd HH:mm:ss 字符串提交，空值不放进参数
      const applyDate = this.formatApplyDate(this.findLookApply.applyDate);
      if (applyDate) {
        params["startTime"] = applyDate.startTime;
        params["endTime"] = applyDate.endTime;
      }
      //向后端发送请求
      this.loading = true;
      this.loadErr = null;
      this.$network
        .findViewApplyPage(params)
        .then(res => {
          if (!res.data || res.data.code != "200") {
            this.loadErr = new Error((res.data && res.data.message) || "看房申请列表获取失败");
            return;
          }
          //后端已按 SQL 分页（findList 带 limit + findCount 回填总数），这里直接落地当前页
          this.allRows = (res.data.data && res.data.data.list) || [];
          this.serverCount = Number((res.data.data && res.data.data.count) || 0);
          this.applyLookPage();
        })
        .catch(err => {
          console.log(err);
          this.loadErr = err || new Error("看房申请列表获取失败");
        })
        .then(() => {
          this.loading = false;
        });
    },
    tableRowClassName({ row, rowIndex }) {
      let index = rowIndex;
      if (index % 2 == 0) {
        return "warning-row";
      } else {
        return "warning-col";
      }
    },
    edit(row) {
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
      //向后端发送请求，把申请人的信息查询出来
      let params = {
        id: row.applyUserId
      };
      this.$network
        .getUser(params)
        .then(res => {
          //查询失败时 applyUser 可能为空，后面发消息前还要再判空
          this.applyUser = (res.data && res.data.data) || {};
          //如果点击进行处理的人是房东，那么就将状态变为已结束,状态为3或4的申请
          if (row.state == 3 || row.state == 4) {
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
                .saveViewApply(params)
                .then(res => {})
                .catch(err => {
                  console.log(err);
                });
            }
          }
        })
        .catch(res => {
          console.log(res);
        });
    },
    deleteApply(id) {
      this.$confirm("确定删除这条申请记录吗？", "提示", {
        confirmButtonText: "确定",
        cancelButtonText: "取消",
        type: "warning"
      })
        .then(res => {
          //想后端发送请求，删除条申请记录
          let params = {
            id: id
          };
          this.deletingId = id;
          this.$network
            .deleteViewApply(params)
            .then(response => {
              this.deletingId = "";
              if (response.data && response.data.code == "200") {
                this.$message({
                  message: "删除成功",
                  type: "success"
                });
                this.findLookApplyByCondition();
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
    adoptApply() {
      //后端没有角色校验，前端按角色门控，避免租客误操作
      if (!this.canApprove) {
        this.$message({
          type: "warning",
          message: "只有房东或管理员可以审批申请"
        });
        return;
      }
      this.$confirm("确定通过这条申请吗？", "提示", {
        confirmButtonText: "确定",
        cancelButtonText: "取消",
        type: "warning"
      })
        .then(res => {
          //向后端发送请求，修改这条信息的状态
          let params = {
            id: this.handleApply.id,
            state: 1
          };
          this.submitting = true;
          this.$network
            .saveViewApply(params)
            .then(response => {
              this.submitting = false;
              if (!response.data || response.data.code != "200") {
                this.$message({
                  type: "error",
                  message: "操作失败，请稍后重试"
                });
                return;
              }
              //向租户发送看房申请通过的消息
              this.sendApplyMessage("看房申请通过", baseMessage.viewApplyAdopt());
              this.$message({
                type: "success",
                message: "操作成功"
              });
              //退出标签页
              this.tableTabsValue = "lookHouseApplyList";
              this.tabList = [];
              //重新查询列表数据
              this.findLookApplyByCondition();
            })
            .catch(err => {
              this.submitting = false;
              console.log(err);
              this.$message({
                type: "error",
                message: "操作失败，请稍后重试"
              });
            });
        })
        .catch(() => {
          this.$message({
            type: "info",
            message: "已取消操作"
          });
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
      // [UI-08] 拒绝原因必填、≤100 字；字段名走跨线契约 rejectReason
      this.$prompt("请填写拒绝原因，租客可见", "拒绝申请", {
        confirmButtonText: "确定",
        cancelButtonText: "取消",
        inputType: "textarea",
        inputPlaceholder: "例如：该时段已有其他预约",
        inputValidator: val => {
          const text = (val || "").trim();
          if (!text) { return "请填写拒绝原因"; }
          if (text.length > 100) { return "拒绝原因不能超过 100 字"; }
          return true;
        }
      })
        .then(value => {
          //向后端发送请求，修改这条信息的状态
          let params = {
            id: this.handleApply.id,
            state: 3,
            rejectReason: (value.value || "").trim()
          };
          this.submitting = true;
          this.$network
            .saveViewApply(params)
            .then(response => {
              this.submitting = false;
              if (!response.data || response.data.code != "200") {
                this.$message({
                  type: "error",
                  message: (response.data && response.data.message) || "操作失败，请稍后重试"
                });
                return;
              }
              //向租户发送看房申请未通过的消息
              this.sendApplyMessage(
                "看房申请未通过",
                baseMessage.viewApplyNotAdopt()
              );
              this.$message({
                type: "success",
                message: "操作成功"
              });
              //退出标签页
              this.tableTabsValue = "lookHouseApplyList";
              this.tabList = [];
              //重新查询列表数据
              this.findLookApplyByCondition();
            })
            .catch(err => {
              this.submitting = false;
              console.log(err);
              this.$message({
                type: "error",
                message: "操作失败，请稍后重试"
              });
            });
        })
        .catch(() => {
          this.$message({
            type: "info",
            message: "已取消操作"
          });
        });
    },
    //另选时间
    chooseOtherTime() {
      //每次打开都清空上一次填写的内容
      this.chooseTimeForm = {
        remake: "",
        date: "",
        time: ""
      };
      this.chooseTimeVisible = true;
    },
    submitChoose() {
      if (!this.canApprove) {
        this.$message({
          type: "warning",
          message: "只有房东或管理员可以另选看房时间"
        });
        return;
      }
      const date = this.chooseTimeForm.date;
      const time = this.chooseTimeForm.time;
      //日期和时间都选完整才能拼出 yyyy-MM-dd HH:mm，否则会出现 " 09:00" 这种非法值
      if (!date || !time) {
        this.$message({
          type: "warning",
          message: "请选择完整的看房日期和时间"
        });
        return;
      }
      let params = {
        id: this.handleApply.id,
        state: 2,
        viewTimeRe: date + " " + time,
        remake: this.chooseTimeForm.remake
      };
      //向后端发送请求，更改申请信息
      this.submitting = true;
      this.$network
        .saveViewApply(params)
        .then(response => {
          this.submitting = false;
          if (!response.data || response.data.code != "200") {
            //失败时保留弹窗，方便重新提交
            this.$message({
              type: "error",
              message: "操作失败，请稍后重试"
            });
            return;
          }
          //向租户发送看房申请另选时间的消息
          this.sendApplyMessage(
            "看房申请另选时间",
            baseMessage.viewApplyChangeTime()
          );
          this.$message({
            type: "success",
            message: "操作成功"
          });
          //保存成功后才关闭弹窗、退出标签页并刷新列表
          this.chooseTimeVisible = false;
          this.tableTabsValue = "lookHouseApplyList";
          this.tabList = [];
          //重新查询列表数据
          this.findLookApplyByCondition();
        })
        .catch(err => {
          this.submitting = false;
          console.log(err);
          this.$message({
            type: "error",
            message: "操作失败，请稍后重试"
          });
        });
    }
  },
  beforeMount() {
    //在页面加载之前，从数据库取出数据
    this.findLookApplyByCondition();
  }
};
</script>

<style scoped>
.applyList {
  /*height: 700px;*/
  /*height: 65vh;*/
  /*overflow: scroll;*/
  /*overflow-x: hidden !important;*/
}

.applyDetail {
  margin: 0 auto;
  width: 100%;
  /* 原来写死 1200px + 600px + overflow:scroll：1280 视口下横向溢出、且常驻两条滚动条 */
  max-width: 1200px;
}

.houseInfoTitle {
  font-size: var(--font-h1);
  font-family: 黑体;
}
.houseInfoContent {
  width: 1000px;
}
.houseMoney {
  font-size: var(--font-kpi);
  font-family: 新細明體-ExtB;
  color: var(--color-danger);
}
.el-col-6 {
  text-align: left;
  margin-top: 30px;
}
.houseInfoDescribe {
  width: 1200px;
}
.describeTitle {
  font-size: var(--font-h2);
  left: 0;
}
.describeContent {
  text-align: left;
}

.applyTitle {
  font-size: var(--font-h2);
}

.apply {
  width: 1200px;
}

.applyFirst {
  display: flex;
}

.applyUser {
  width: 600px;
}
.detail {
  width: 600px;
}
.applyUserTitle {
  font-size: var(--font-sm);
}
.detailTitle {
  font-size: var(--font-sm);
}
.infoOut {
  display: flex;
}

.userCard {
  width: 400px;
  margin: 0 auto;
}
.infoDetail {
  display: block;
  width: 100%;
}

.userName {
  font-size: var(--font-xl);
  font-family: 华文楷体;
}

.birthday {
  height: 40px;
}

.mobile {
  text-align: left;
  margin-left: 10px;
}
.email {
  text-align: left;
  margin-left: 10px;
}
.applyDetailCard {
  width: 400px;
  margin: 0 auto;
}
.funBtn {
  justify-content: space-between;
  margin-top: 10px;
  margin-left: 65px;
}
.tag {
  text-align: center;
  display: block;
  margin: 0px 100px;
  margin-top: 10px;
}

/* [UI-08] 拒绝原因灰字 */
.reject-reason {
  margin-top: 8px;
  font-size: var(--font-caption);
  color: var(--text-muted);
  text-align: left;
  padding-left: 20px;
}

/* [P2-05] 列表次要信息行（脱敏手机号） */
.sub-text {
  display: inline-block;
  margin-left: 6px;
  font-size: var(--font-caption);
  color: var(--text-muted);
}
</style>
