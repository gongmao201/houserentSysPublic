<template>
  <div class="picManage">
    <!-- 统一页面头：标题 + 一句话说明（样式在 App.vue 全局 .page-head） -->
    <div class="page-head">
      <div>
        <div class="page-title">图片管理</div>
        <div class="page-sub">房源图、头像与合同附件的统一管理入口</div>
      </div>
    </div>

    <el-form :inline="true" size="small" :model="findPic" class="findPic">
      <el-form-item label="图片类型">
        <!-- [UI-16] 类型下拉可清除 -->
        <el-select v-model="findPic.type" placeholder="请选择图片类型" clearable>
          <el-option v-for="item in typeList" :label="item.label" :value="item.value" :key="item.value"></el-option>
        </el-select>
      </el-form-item>
      <el-button type="primary" size="mini" @click="findPage">查询</el-button>
      <!-- [UI-16] 补重置 -->
      <el-button size="mini" @click="resetFind">重置</el-button>
      <el-button type="primary" size="mini" @click="addPic" v-if="findPic.type==1">增加图片</el-button>
    </el-form>
    <ListState
      :loading="loading"
      :error="loadErr"
      :empty="!loading && !loadErr && picList.length === 0"
      empty-text="暂无图片"
      @retry="findPage"
    >
    <el-table :data="picList"
              :row-class-name="tableRowClassName"
              style="width: 100%;"
              >
      <el-table-column type="index" fixed prop="index" :index="i => (picPage.pageNo - 1) * picPage.pageSize + i + 1"></el-table-column>
      <el-table-column prop="name" label="图片名" width="200"></el-table-column>
      <el-table-column prop="type" label="图片类型" width="100"></el-table-column>
      <el-table-column label="状态" width="150">
        <template slot-scope="scope">

          <el-switch style="display: block"
                     v-model="scope.row.state"
                     active-color="var(--color-success)"
                     inactive-color="var(--color-danger)"
                     :active-value="1"
                     :inactive-value="0"
                     active-text="正常"
                     inactive-text="停用"
                     @change="changeState($event,scope.row.id,scope.row)"></el-switch>
        </template>
      </el-table-column>
      <el-table-column label="图片" width="150">
        <template slot-scope="scope">
          <el-image :src="scope.row.type==7?scope.row.url:picLocal+scope.row.url" class="picShow"></el-image>
        </template>
      </el-table-column>
      <el-table-column prop="houseId" label="房源Id"></el-table-column>
      <el-table-column prop="updateBy.id" label="更新人"></el-table-column>
      <el-table-column prop="updateDate" label="更新时间"></el-table-column>
      <el-table-column label="操作" width="130px">
        <template v-slot="scope">
          <el-button size="mini" type="warning" icon="el-icon-delete" title="删除" :loading="deletingId === scope.row.id" @click="deletePic(scope.row.id)"></el-button>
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
      :page-size="picPage.pageSize"
      :current-page="picPage.pageNo"
      :total="picPage.count"></el-pagination>
    <el-dialog title="添加小程序轮播图" :visible.sync="type1Visible" :close-on-click-modal="false">
      <!--类似用户头像-->
      <div class="infoImg">
        <el-image :src="picLocal+''+picUrl" style="width: 300px;height: 200px;"></el-image>
        <!-- [UI-16] 上传改手动 http-request，上传中显示骨架 -->
        <el-upload
          :http-request="doUpload"
          :show-file-list="false"
          list-type="picture-card"
          style="margin-top: 20px">
          <i class="el-icon-plus"></i>
        </el-upload>
        <div v-if="uploading" class="upload-skeleton">
          <el-skeleton :count="1" animated>
            <template slot="template">
              <el-image style="width: 148px; height: 148px" fit="cover"></el-image>
            </template>
          </el-skeleton>
          <div class="upload-skeleton-text">图片上传中…</div>
        </div>
      </div>
      <div slot="footer" class="dialog-footer">
        <el-button @click="type1Visible = false" size="mini">取 消</el-button>
        <el-button type="primary" @click="addPicType1"  size="mini">确 定</el-button>
      </div>
    </el-dialog>
  </div>
</template>

<script>
import {base} from "../config";
import { applyPage } from "../utils/page";
import ListState from "../components/ListState";
import axios from "axios";

export default {
  name: "PicManage",
  components: { ListState },
  data(){
    return{
      picName:'',
      picUrl:'',
      type1Visible:false,
      loading:false,
      // [UI-16] 手动上传中标记 + 行级删除 loading
      uploading:false,
      deletingId:'',
      loadErr:null,
      findPic:{
        type:1
      },
      picLocal: base.picLocal,
      baseUrl:base.baseUrl,
      picList:[
      ],
      picPage:{
        pageNo:1,
        pageSize:10,
        count:0,
      },
      //后端 findPage 返回的行（服务端分页时即当前页），保留下来供本地模式兜底
      allRows:[],
      serverCount:0,
      //图片类型(1:小程序轮播图,2:按钮,3:公用,4:系统，5:房源，6:用户,7:微信小程序头像
      typeList:[
        {
          value:1,
          label:'小程序轮播图'
        },
        {
          value:2,
          label:'按钮'
        },
        {
          value:3,
          label:'公用'
        },
        {
          value:4,
          label:'系统'
        },
        {
          value:5,
          label:'房源'
        },
        {
          value:6,
          label:'用户'
        },
        {
          value: 7,
          label:'微信小程序头像'
        }
      ]
    }
  },
  methods:{
    // [UI-16] 重置筛选条件并刷新
    resetFind(){
      this.findPic.type = null;
      this.findPage();
    },
    deletePic(id){
      this.$confirm('确定删除这张图片吗？','提示',{
        confirmButtonText: '确定',
        cancelButtonText: '取消',
        type: 'warning'
      }).then(() => {
        let params = {
          id:id
        }
        this.deletingId = id;
        this.$network.deletePic(params).then(res=>{
          this.deletingId = '';
          if(res.data.code=='200'){
            this.$message({
              type: 'success',
              message: '删除成功!'
            });
            this.findPage();
          }else{
            this.$message.error("删除失败")
          }
        }).catch(()=>{
          this.deletingId = '';
          this.$message.error("删除失败")
        })
      }).catch(() => {
        this.$message({
          type: 'info',
          message: '已取消删除'
        });
      });
    },
    tableRowClassName({row, rowIndex}) {
      let index = rowIndex;
      if (index % 2 == 0) {
        return 'warning-row'
      } else {
        return 'warning-col'
      }
    },
    // [A-P1] 双模式：后端已 SQL 分页时翻页要重新请求；仍是全量返回时本地切页（见 utils/page.js）
    applyPicPage(){
      applyPage(this, { all: this.allRows, count: this.serverCount, page: this.picPage, listKey: "picList" });
    },
    sizeChange(val){
      this.picPage.pageSize = val;
      this.picPage.pageNo = 1;
      if (this.picPage.serverPaged) { this.findPage({ keepPage: true }); return; }
      this.applyPicPage();
    },
    currentChange(val){
      this.picPage.pageNo = val;
      if (this.picPage.serverPaged) { this.findPage({ keepPage: true }); return; }
      this.applyPicPage();
    },
    //翻页按钮本身会触发 currentChange，这里只按当前页码重绘，不再发请求
    prevClick(){
      if (!this.picPage.serverPaged) this.applyPicPage();
    },
    nextClick(){
      if (!this.picPage.serverPaged) this.applyPicPage();
    },
    findPage(opts){
      //默认回第 1 页（筛选/增删改后），只有翻页保留当前页码
      if (!(opts && opts.keepPage)) {
        this.picPage.pageNo = 1;
      }
      let params = {
        pageNo: this.picPage.pageNo,
        pageSize: this.picPage.pageSize,
        type:this.findPic.type,
      }
      //加载图片数据
      this.loading = true;
      this.loadErr = null;
      this.$network.findPicPage(params).then(res=>{
        if(res.data.code=="200"){
          //后端已按 SQL 分页（findList 带 limit + findCount 回填总数），这里直接落地当前页
          this.allRows = (res.data.data && res.data.data.list) || [];
          this.serverCount = Number((res.data.data && res.data.data.count) || 0);
          this.applyPicPage();
        }else{
          this.loadErr = new Error(res.data.message || "图片列表获取失败");
        }
      }).catch(err=>{
        console.log(err)
        this.loadErr = err || new Error("图片列表获取失败");
      }).then(()=>{
        this.loading = false;
      })
    },
    changeState(val,id,row){
      //el-switch 的 v-model 已先改成新值，这里记下旧值用于失败回滚
      const oldVal = val === 1 ? 0 : 1;
      let params = {
        state:val,
        id:id
      }
      this.$network.updatePic(params).then(res=>{
        if(res.data.code=='200'){
          this.$message.success("修改成功")
        }else{
          this.$message.error("修改失败")
          if(row){
            row.state = oldVal;
          }
        }
      }).catch(err=>{
        console.log(err)
        //请求异常同样回滚开关状态，避免界面与后端不一致
        if(row){
          row.state = oldVal;
        }
      })
    },
    addPic(){
      //每次打开弹窗都从空开始，避免沿用上一次上传的图片
      this.picUrl = '';
      this.picName = '';
      this.type1Visible = true;
    },
    // [UI-16] 手动上传：校验 + FormData 直传，上传中显示骨架
    doUpload(options){
      const file = options && options.file;
      if (!file || !file.type || file.type.indexOf('image/') !== 0) {
        this.$message.error("只能上传图片文件");
        return;
      }
      if (file.size > 10 * 1024 * 1024) {
        this.$message.error("图片大小不能超过 10MB");
        return;
      }
      this.uploading = true;
      const fd = new FormData();
      fd.append('file', file);
      axios.post(base.baseUrl + '/pic/uploadPic', fd, {
        headers: {
          'Content-Type': 'multipart/form-data',
          token: localStorage.getItem('token') || ''
        }
      }).then(res => {
        const r = res.data;
        if (r && r.code == "200") {
          this.picUrl = r.data;
          this.picName = file.name;
          this.$message.success("上传成功");
        } else {
          this.$message.error((r && r.message) || "上传失败！");
        }
      }).catch(err => {
        console.log(err);
        this.$message.error("上传失败！");
      }).then(() => {
        this.uploading = false;
      });
    },
    addPicType1(){
      //图片地址为空时不提交
      if(!this.picUrl){
        this.$message.error("请先上传图片");
        return;
      }
      //将图片实体类整合为一个实体类
      let params = {
        url:this.picUrl,
        name:this.picName,
        type:1,
        state:1,
      }
      this.$network.updatePic(params).then(res=>{
        if(res.data.code=='200'){
          this.$message.success("新增成功");
          this.type1Visible = false;
          this.findPage();
        }else{
          //失败时提示并保持弹窗打开，方便重新上传后重试
          this.$message.error(res.data.message || "新增失败");
        }
      }).catch(err=>{
        console.log(err)
      })
    }
  },
  beforeMount() {
    //加载图片数据
    this.findPage();
  }
}
</script>

<style scoped>
.picShow{
  height: 50px;
  width: 50px;
}
.upload-skeleton{
  margin-top: 12px;
}
.upload-skeleton-text{
  margin-top: 6px;
  font-size: var(--font-caption);
  color: var(--text-muted);
}
</style>
