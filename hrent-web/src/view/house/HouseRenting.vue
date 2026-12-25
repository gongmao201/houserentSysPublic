<template>
  <div class="houseRenting">
    <!-- 统一页面头：标题 + 一句话说明（样式在 App.vue 全局 .page-head） -->
    <div class="page-head">
      <div>
        <div class="page-title">在租列表</div>
        <div class="page-sub">当前所有生效中的租约，可按房源编号筛选；合同可在行内直接打开</div>
      </div>
    </div>

    <el-form :inline="true" :model="searchRenting" class="searchRenting" size="small">
      <el-form-item label="房源编号">
        <el-input v-model="searchRenting.houseId" clearable placeholder="请输入房源编号"></el-input>
      </el-form-item>
      <el-button type="primary" size="small" @click="findRentingPage">搜索</el-button>
    </el-form>
    <ListState
      :loading="loading"
      :error="loadErr"
      :empty="!loading && !loadErr && rentingList.length === 0"
      empty-text="暂无在租记录"
      @retry="findRentingPage"
    >
    <el-table :data="rentingList"
            :row-class-name="tableRowClassName"
            style="width: 100%;">
        <el-table-column type="index" label="序号" :index="i => (rentingPage.pageNo - 1) * rentingPage.pageSize + i + 1"></el-table-column>
      <el-table-column prop="id" label="在租编号" width="150px" show-overflow-tooltip sortable></el-table-column>
      <el-table-column prop="houseId" label="房源编号" width="180px" show-overflow-tooltip></el-table-column>
      <el-table-column prop="tenantName" label="租客"></el-table-column>
      <el-table-column prop="money" label="租金(元/月)" sortable></el-table-column>
      <el-table-column prop="startTime" label="起租时间" sortable></el-table-column>
      <el-table-column prop="endTime" label="到期时间" sortable></el-table-column>
      <el-table-column label="合同">
        <template v-slot="scope">
          <el-link v-if="scope.row.contract" type="primary" :href="baseUrl + scope.row.contract" target="_blank">查看合同</el-link>
          <span v-else>未上传</span>
        </template>
      </el-table-column>
      <el-table-column prop="createDate" label="创建时间" sortable></el-table-column>
      <el-table-column label="操作" width="100px">
        <template v-slot="scope">
          <!-- [UI-16] icon-only 按钮补 title + 行级 loading -->
          <el-button size="mini" type="warning" icon="el-icon-delete" title="删除" :loading="deletingId === scope.row.id" @click="deleteRenting(scope.row.id)"></el-button>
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
      :page-size="rentingPage.pageSize"
      :current-page="rentingPage.pageNo"
      :total="rentingPage.count">
    </el-pagination>
  </div>
</template>

<script>
import { base } from "../../config";
import { applyPage } from "../../utils/page";
import ListState from "../../components/ListState";

export default {
  name: "HouseRenting",
  components: { ListState },
  data() {
    return {
      baseUrl: base.picLocal,
      loading: false,
      // [UI-16] 行级删除 loading
      deletingId: "",
      loadErr: null,
      searchRenting: {
        houseId: ""
      },
      rentingPage: {
        count: 0,
        pageSize: 10,
        pageNo: 1
      },
      //后端 findPage 返回的行（服务端分页时即当前页），保留下来供本地模式兜底
      allRows: [],
      serverCount: 0,
      rentingList: []
    };
  },
  methods: {
    // [A-P1] 双模式：后端已 SQL 分页时翻页要重新请求；仍是全量返回时本地切页（见 utils/page.js）
    applyRentingPage() {
      applyPage(this, {
        all: this.allRows,
        count: this.serverCount,
        page: this.rentingPage,
        listKey: "rentingList"
      });
    },
    sizeChange(val) {
      this.rentingPage.pageSize = val;
      this.rentingPage.pageNo = 1;
      if (this.rentingPage.serverPaged) {
        this.findRentingPage({ keepPage: true });
        return;
      }
      this.applyRentingPage();
    },
    currentChange(val) {
      this.rentingPage.pageNo = val;
      if (this.rentingPage.serverPaged) {
        this.findRentingPage({ keepPage: true });
        return;
      }
      this.applyRentingPage();
    },
    tableRowClassName({ row, rowIndex }) {
      let index = rowIndex;
      if (index % 2 == 0) {
        return "warning-row";
      } else {
        return "warning-col";
      }
    },
    findRentingPage(opts) {
      //默认回第 1 页（查询/删除后），只有翻页保留当前页码
      if (!(opts && opts.keepPage)) {
        this.rentingPage.pageNo = 1;
      }
      //在租分页接口通过表单参数接收查询条件
      let params = {
        pageNo: this.rentingPage.pageNo,
        pageSize: this.rentingPage.pageSize,
        houseId: this.searchRenting.houseId
      };
      this.loading = true;
      this.loadErr = null;
      this.$network
        .findRentingListPage(params)
        .then(res => {
          if (res.data.code == "200") {
            //后端已按 SQL 分页（findList 带 limit + findCount 回填总数），这里直接落地当前页
            this.allRows = (res.data.data && res.data.data.list) || [];
            this.serverCount = Number((res.data.data && res.data.data.count) || 0);
            this.applyRentingPage();
          } else {
            this.loadErr = new Error(res.data.message || "在租列表获取失败");
          }
        })
        .catch(err => {
          console.log(err);
          this.loadErr = err || new Error("在租列表获取失败");
        })
        .then(() => {
          this.loading = false;
        });
    },
    deleteRenting(id) {
      this.$confirm("是否删除该在租记录?", "警告", {
        confirmButtonText: "确定",
        cancelButtonText: "取消",
        type: "warning"
      })
        .then(() => {
          this.deletingId = id;
          this.$network.deleteRenting({ id: id }).then(res => {
            this.deletingId = "";
            if (res.data.code == "200") {
              this.$message.success(res.data.message);
              this.findRentingPage();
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
    //发送请求，查询在租列表
    this.findRentingPage();
  }
};
</script>

<style scoped>
/* float 会脱离文档流，表单高度不计入父级、下面的表格会顶上来；改 flex 行 */
.searchRenting {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3) var(--space-5);
  margin-bottom: var(--space-3);
  float: none;
}

.searchRenting .el-form-item {
  margin: 0;
}
</style>
