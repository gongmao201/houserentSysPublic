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
        <el-select v-model="findPic.type" placeholder="请选择图片类型">
          <el-option v-for="item in typeList" :label="item.label" :value="item.value" :key="item.value"></el-option>
        </el-select>
      </el-form-item>
      <el-button type="primary" size="mini" @click="findPage">查询</el-button>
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
          <el-button size="mini" type="warning" icon="el-icon-delete" @click="deletePic(scope.row.id)"></el-button>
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
        <el-upload
          :headers="uploadHeaders"
          :action="uploadHead"
          :on-success="uploadSuccess"
          :before-upload="beforeUpload"
          :show-file-list="false"
          list-type="picture-card"
          style="margin-top: 20px">
          <i class="el-icon-plus"></i>
        </el-upload>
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
import { applyLocalPage } from "../utils/page";
import ListState from "../components/ListState";

export default {
  name: "PicManage",
  components: { ListState },
  data(){
    return{
      picName:'',
      uploadHead:base.baseUrl+'/pic/uploadPic',
      picUrl:'',
      type1Visible:false,
      loading:false,
      loadErr:null,
      findPic:{
        type:1
      },
      uploadHeaders:{},
      picLocal: base.picLocal,
      baseUrl:base.baseUrl,
      picList:[
      ],
      picPage:{
        pageNo:1,
        pageSize:10,
        count:0,
      },
      //后端 findPage 不分页且 count 恒 0（见 utils/page.js），这里保留全量做本地分页
      allRows:[],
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
    deletePic(id){
      this.$confirm('确定删除这张图片吗？','提示',{
        confirmButtonText: '确定',
        cancelButtonText: '取消',
        type: 'warning'
      }).then(() => {
        let params = {
          id:id
        }
        this.$network.deletePic(params).then(res=>{
          if(res.data.code=='200'){
            this.$message({
              type: 'success',
              message: '删除成功!'
            });
            this.findPage();
          }else{
            this.$message.error("删除失败")
          }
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
    //本地分页：后端 findPage 不 LIMIT 且 count 恒 0（见 utils/page.js），这里自己切页
    applyPicPage(){
      applyLocalPage(this, { all: this.allRows, page: this.picPage, listKey: "picList" });
    },
    sizeChange(val){
      this.picPage.pageSize = val;
      this.picPage.pageNo = 1;
      this.applyPicPage();
    },
    currentChange(val){
      this.picPage.pageNo = val;
      this.applyPicPage();
    },
    //翻页按钮本身会触发 currentChange，这里只按当前页码重绘，不再发请求
    prevClick(){
      this.applyPicPage();
    },
    nextClick(){
      this.applyPicPage();
    },
    findPage(){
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
          //后端返回全量 list 且 count 恒 0，先落地全量再本地切页
          this.allRows = (res.data.data && res.data.data.list) || [];
          this.picPage.pageNo = 1;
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
    uploadSuccess(response, file, fileList){
      if(response.code=="200"){
        this.picUrl = response.data;
        this.picName = file.name;
        fileList=[];
        this.$message.success("上传成功")
      }else{
        this.$message.error("上传失败！");
      }
    },
    beforeUpload(file){
      if (localStorage.getItem('token')) {
        this.uploadHeaders.token = localStorage.getItem('token');
      }
      //基础校验：只允许图片，且不超过 10MB
      if (!file || !file.type || file.type.indexOf('image/') !== 0) {
        this.$message.error("只能上传图片文件");
        return false;
      }
      if (file.size > 10 * 1024 * 1024) {
        this.$message.error("图片大小不能超过 10MB");
        return false;
      }
      return true;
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
</style>
