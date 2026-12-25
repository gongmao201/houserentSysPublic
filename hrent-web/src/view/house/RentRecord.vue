<template>
  <div class="rentRecord">
    <!-- 统一页面头：标题 + 一句话说明（样式在 App.vue 全局 .page-head） -->
    <div class="page-head">
      <div>
        <div class="page-title">租金记录</div>
        <div class="page-sub">按期查看每笔租金的应缴与实缴情况，逾期会在状态列标红</div>
      </div>
    </div>

    <el-form :inline="true" :model="searchRent" class="searchRent" size="small">
      <el-form-item label="状态">
        <el-select v-model="searchRent.state" placeholder="租金状态" clearable>
          <el-option label="未到时间" :value="0"></el-option>
          <el-option label="已到时间" :value="1"></el-option>
          <el-option label="已交租" :value="2"></el-option>
        </el-select>
      </el-form-item>
      <el-form-item label="在租编号">
        <el-input v-model="searchRent.rentingId" clearable placeholder="请输入在租编号"></el-input>
      </el-form-item>
      <el-button type="primary" size="small" @click="findRentPage">搜索</el-button>
    </el-form>
    <ListState
      :loading="loading"
      :error="loadErr"
      :empty="!loading && !loadErr && rentList.length === 0"
      empty-text="暂无租金记录"
      @retry="findRentPage"
    >
    <el-table :data="rentList"
            :row-class-name="tableRowClassName"
            style="width: 100%;">
        <el-table-column type="index" label="序号" :index="i => (rentPage.pageNo - 1) * rentPage.pageSize + i + 1"></el-table-column>
      <el-table-column prop="id" label="记录编号" width="150px" show-overflow-tooltip sortable></el-table-column>
      <el-table-column prop="rentingId" label="在租编号" width="150px" show-overflow-tooltip></el-table-column>
      <el-table-column prop="tenantName" label="租客"></el-table-column>
      <el-table-column prop="payableTime" label="应缴日期" sortable></el-table-column>
      <el-table-column prop="payTime" label="实缴日期" sortable></el-table-column>
      <el-table-column prop="state" label="状态" sortable>
        <template v-slot="scope">
          <el-tag v-if="scope.row.state == 0">未到时间</el-tag>
          <el-tag v-if="scope.row.state == 1" type="warning">已到时间</el-tag>
          <el-tag v-if="scope.row.state == 2" type="success">已交租</el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="createDate" label="创建时间" sortable></el-table-column>
      <el-table-column label="操作" width="100px">
        <template v-slot="scope">
          <!-- [UI-16] icon-only 按钮补 title + 行级 loading -->
          <el-button size="mini" type="warning" icon="el-icon-delete" title="删除" :loading="deletingId === scope.row.id" @click="deleteRent(scope.row.id)"></el-button>
        </template>
      </el-table-column>
    </el-table>
    </ListState>
    <el-pagination
      @size-change="sizeChange"
      @current-change="currentChange"
      background
      layout="total,sizes,prev, pager, next"
      :page-sizes="[10, 20, 30, 40]"
      :page-size="rentPage.pageSize"
      :current-page="rentPage.pageNo"
      :total="rentPage.count">
    </el-pagination>
  </div>
</template>

<script>
import { applyPage } from "../../utils/page";
import ListState from "../../components/ListState";

export default {
  name: "RentRecord",
  components: { ListState },
  data() {
    return {
      loading: false,
      // [UI-16] 行级删除 loading
      deletingId: "",
      loadErr: null,
      searchRent: {
        state: null,
        rentingId: ""
      },
      rentPage: {
        count: 0,
        pageSize: 10,
        pageNo: 1
      },
      //后端 findPage 返回的行（服务端分页时即当前页），保留下来供本地模式兜底
      allRows: [],
      serverCount: 0,
      rentList: []
    };
  },
  methods: {
    // [A-P1] 双模式：后端已 SQL 分页时翻页要重新请求；仍是全量返回时本地切页（见 utils/page.js）
    applyRentPage() {
      applyPage(this, {
        all: this.allRows,
        count: this.serverCount,
        page: this.rentPage,
        listKey: "rentList"
      });
    },
    sizeChange(val) {
      this.rentPage.pageSize = val;
      this.rentPage.pageNo = 1;
      if (this.rentPage.serverPaged) {
        this.findRentPage({ keepPage: true });
        return;
      }
      this.applyRentPage();
    },
    currentChange(val) {
      this.rentPage.pageNo = val;
      if (this.rentPage.serverPaged) {
        this.findRentPage({ keepPage: true });
        return;
      }
      this.applyRentPage();
    },
    tableRowClassName({ row, rowIndex }) {
      let index = rowIndex;
      if (index % 2 == 0) {
        return "warning-row";
      } else {
        return "warning-col";
      }
    },
    findRentPage(opts) {
      //默认回第 1 页（查询/删除后），只有翻页保留当前页码
      if (!(opts && opts.keepPage)) {
        this.rentPage.pageNo = 1;
      }
      //租金记录分页接口通过表单参数接收查询条件
      let params = {
        pageNo: this.rentPage.pageNo,
        pageSize: this.rentPage.pageSize,
        rentingId: this.searchRent.rentingId
      };
      if (this.searchRent.state != null) {
        params["state"] = this.searchRent.state;
      }
      this.loading = true;
      this.loadErr = null;
      this.$network
        .findRentPage(params)
        .then(res => {
          if (res.data.code == "200") {
            //后端已按 SQL 分页（findList 带 limit + findCount 回填总数），这里直接落地当前页
            this.allRows = (res.data.data && res.data.data.list) || [];
            this.serverCount = Number((res.data.data && res.data.data.count) || 0);
            this.applyRentPage();
          } else {
            this.loadErr = new Error(res.data.message || "租金记录获取失败");
          }
        })
        .catch(err => {
          console.log(err);
          this.loadErr = err || new Error("租金记录获取失败");
        })
        .then(() => {
          this.loading = false;
        });
    },
    deleteRent(id) {
      this.$confirm("是否删除该租金记录?", "警告", {
        confirmButtonText: "确定",
        cancelButtonText: "取消",
        type: "warning"
      })
        .then(() => {
          this.deletingId = id;
          this.$network.deleteRent({ id: id }).then(res => {
            this.deletingId = "";
            if (res.data.code == "200") {
              this.$message.success(res.data.message);
              this.findRentPage();
            } else {
              this.$message.error(res.data.message);
            }
          }).catch(err => {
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
    }
  },
  mounted() {
    //发送请求，查询租金记录列表
    this.findRentPage();
  }
};
</script>

<style scoped>
/* float 会脱离文档流，表单高度不计入父级、下面的表格会顶上来；改 flex 行 */
.searchRent {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3) var(--space-5);
  margin-bottom: var(--space-3);
  float: none;
}

.searchRent .el-form-item {
  margin: 0;
}
</style>
