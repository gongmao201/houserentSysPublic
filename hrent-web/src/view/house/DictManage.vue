<template>
  <div class="dictManage">
    <!-- 统一页面头：标题 + 一句话说明（样式在 App.vue 全局 .page-head） -->
    <div class="page-head">
      <div>
        <div class="page-title">字典管理</div>
        <div class="page-sub">维护房源类型、标签等下拉选项的取值</div>
      </div>
    </div>

    <el-tabs type="card" @edit="handleTabsEdit" v-model="tableTabsValue">
      <el-tab-pane label="字典列表" name="dictList">
        <el-form :inline="true" :model="searchDict" class="searchDict" size="small">
          <el-form-item label="字典类型">
            <el-select v-model="searchDict.type" filterable  placeholder="字典类型" clearable>
              <el-option v-for="item in dictTypeList" :label="item.type" :value="item.type" :key="item.id"></el-option>
            </el-select>
          </el-form-item>
          <el-form-item label="检索条件">
            <el-input v-model="searchDict.condition" placeholder="请输入字典意思或描述"></el-input>
          </el-form-item>
          <el-button type="primary" size="small" @click="findDictPage">搜索</el-button>
          <el-button type="primary" size="small" @click="addDict">添加字典</el-button>
        </el-form>
        <ListState
          :loading="loading"
          :error="loadErr"
          :empty="!loading && !loadErr && dictList.length === 0"
          empty-text="暂无字典"
          @retry="findDictPage"
        >
        <el-table :data="dictList"
            :row-class-name="tableRowClassName"
            style="width: 100%;">
        <el-table-column type="index" :index="i => (dictPage.pageNo - 1) * dictPage.pageSize + i + 1"></el-table-column>
          <el-table-column prop="value" label="字典值" sortable></el-table-column>
          <el-table-column prop="label" label="字典意思"></el-table-column>
          <el-table-column prop="type" label="字典类型"></el-table-column>
          <el-table-column prop="description" label="描述"></el-table-column>
          <el-table-column prop="sort" label="排序" sortable></el-table-column>
          <el-table-column prop="createBy" label="创建人">
            <template v-slot="scope">
              {{scope.row.createBy==null?"":scope.row.createBy.name}}
            </template>
          </el-table-column>

          <el-table-column prop="createDate" label="创建时间" sortable></el-table-column>
          <el-table-column label="操作" width="130px">
            <template v-slot="scope">
              <!-- [UI-16] icon-only 按钮补 title + 行级 loading -->
              <el-button size="mini" type="primary" icon="el-icon-edit" title="编辑" @click="edit(scope.row)"></el-button>
              <el-button size="mini" type="warning" icon="el-icon-delete" title="删除" :loading="deletingId === scope.row.id" @click="deleteUser(scope.row.id)"></el-button>
            </template>
          </el-table-column>
        </el-table>
        </ListState>

        <el-dialog :visible.sync="dictDialogVisible" title="修改字典" width="30%">
          <el-form :model="dictEdit" :rules="rules" ref="dictEdit">
            <el-form-item label="字典值：" class="is-required" prop="value">
              <el-input v-model="dictEdit.value" placeholder="请输入字典的值"></el-input>
            </el-form-item>
            <el-form-item label="字典意思：" class="is-required" prop="label">
              <el-input v-model="dictEdit.label" placeholder="请输入字典意思"></el-input>
            </el-form-item>
            <el-form-item label="字典类型：" class="is-required" prop="type">
              <el-input v-model="dictEdit.type" placeholder="请输入字典类型"></el-input>
            </el-form-item>
            <el-form-item label="字典描述：" class="is-required" prop="description">
              <el-input v-model="dictEdit.description" placeholder="请输入字典描述"></el-input>
            </el-form-item>
            <el-form-item label="字典排序：" prop="sort">
              <el-input v-model="dictEdit.sort" placeholder="请输入字典排序"></el-input>
            </el-form-item>
            <el-form-item class="editBtn">
              <el-button type="primary" size="small" @click="editDictCols('dictEdit')">修改</el-button>
              <el-button size="small" @click="cancelEdit">取消</el-button>
            </el-form-item>
          </el-form>
        </el-dialog>

        <el-pagination
          @size-change="sizeChange"
          @current-change="currentChange"
          @prev-click="prevClick"
          @next-click="nextClick"
          background
          layout="total,sizes,prev, pager, next"
          :page-sizes="[10, 20, 30, 40]"
          :page-size="dictPage.pageSize"
          :current-page="dictPage.pageNo"
          :total="dictPage.count">
        </el-pagination>
      </el-tab-pane>
      <el-tab-pane v-for="item in tabList" :label="item.title" :name="item.name" :key="item.name" closable>
        <el-form :model="addDictCols" :rules="rules" ref="addDictCols" class="addDictCols" size="small">
          <el-form-item label="字典值：" prop="value" class="is-required">
            <el-input v-model="addDictCols.value" placeholder="请输入字典的值"></el-input>
          </el-form-item>
          <el-form-item label="字典意思：" prop="label" class="is-required">
            <el-input v-model="addDictCols.label" placeholder="请输入字典意思"></el-input>
          </el-form-item>
          <el-form-item label="字典类型：" prop="type" class="is-required">
            <el-input v-model="addDictCols.type" placeholder="请输入字典类型"></el-input>
          </el-form-item>
          <el-form-item label="字典描述：" prop="description" class="is-required">
            <el-input v-model="addDictCols.description" placeholder="请输入字典描述"></el-input>
          </el-form-item>
          <el-form-item label="字典排序：" prop="sort">
            <el-input v-model="addDictCols.sort" placeholder="请输入字典排序"></el-input>
          </el-form-item>
          <el-form-item class="addBtn">
            <el-button type="primary" size="small" @click="addCols('addDictCols')">添加</el-button>
            <el-button size="small" @click="cancel">取消</el-button>
          </el-form-item>
        </el-form>
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<script>
import { applyPage } from "../../utils/page";
import ListState from "../../components/ListState";

//字典表单的空值：每次返回新对象，避免多个表单共用同一引用
function emptyDict() {
  return {
    id: "",
    value: "",
    label: "",
    type: "",
    description: "",
    sort: ""
  };
}

export default {
  name: "DictManage",
  components: { ListState },
  data(){
    return{
      loading:false,
      // [UI-16] 行级删除 loading
      deletingId:'',
      loadErr:null,
      ruleForm:{
        value:'',
        label:'',
        type:'',
        description:'',
        sort:'',
      },
      rules:{
        value:[
          { required: true, message: '请输入字典值', trigger: 'blur' }
        ],
        label:[
          { required: true, message: '请输入字典意思', trigger: 'blur' }
        ],
        type:[
          { required: true, message: '请输入字典类型', trigger: 'blur' }
        ],
        description:[
          { required: true, message: '请输入字典描述', trigger: 'blur' }
        ],
      },
      dictEdit:emptyDict(),
      dictDialogVisible:false,
      dictPage:{
        count:0,
        pageSize:10,
        pageNo: 1
      },
      addDictCols:{
        value:'',
        label:'',
        type:'',
        description:'',
        sort:'',
      },
      dictTypeList:[
        {
          id:'1',
          type:'hrent_role'
        },
        {
          id:'2',
          type: 'hrent_state'
        }
      ],
      searchDict:{
        type:'',
        condition:''
      },
      tableTabsValue:'dictList',
      tabList:[

      ],
      dictList:[

      ],
      //后端 findPage 返回的行（服务端分页时即当前页），保留下来供本地模式兜底
      allRows:[],
      serverCount:0
    }
  },
  methods:{
    cancelEdit(){
      this.dictDialogVisible = false;
      //用新对象重置，避免把同一个引用赋给 dictEdit 后相互污染
      this.dictEdit = emptyDict();
    },
    editDictCols(formName){
      let form = Array.isArray(this.$refs[formName]) ? this.$refs[formName][0] : this.$refs[formName];
      if (!form) {
        return false;
      }
      form.validate((valid) => {
        if (valid) {
          let params = this.dictEdit;
          this.$network.editDict(params).then(res=>{
            if(res.data.code=='200'){
              this.$message.success(res.data.message);
              this.dictEdit = emptyDict();
              this.dictDialogVisible = false;
              this.findDictPage();
            }else{
              //失败时提示并保持弹窗打开，方便用户修改后重试
              this.$message.error(res.data.message || '修改字典失败');
            }
          }).catch(err=>{
            console.log(err);
          })
        } else {
          return false;
        }
      });
    },
    edit(row){
      //整对象重建，保证本次编辑的数据与上一次编辑的数据互不影响
      this.dictEdit = {
        id: row.id == null ? '' : row.id,
        value: row.value == null ? '' : row.value,
        label: row.label == null ? '' : row.label,
        type: row.type == null ? '' : row.type,
        description: row.description == null ? '' : row.description,
        sort: row.sort == null ? '' : row.sort,
      };
      this.dictDialogVisible = true;
    },
    deleteUser(id){
      //根据id删除字典值
      this.$confirm('是否删除该字典?','警告',{
        confirmButtonText:'确定',
        cancelButtonText:'取消',
        type:'warning'
      }).then(()=>{
        let params = {
          id:id
        }
        //向后端发送请求，删除该字典
        this.deletingId = id;
        this.$network.deleteDict(params).then(res=>{
          this.deletingId = '';
          if(res.data.code=='200'){
            this.$message.success(res.data.message);
            this.findDictPage();
          }else{
            this.$message.error(res.data.message);
          }

        }).catch(err=>{
          this.deletingId = '';
          console.log(err);
        })

      })
    },
    handleTabsEdit(targetName, action){
      if(action==='remove'){
        this.tabList=[];
        this.tableTabsValue='dictList';
        this.addDictCols = {
          value:'',
          label:'',
          type:'',
          description:'',
          sort:'',
        }
      }
    },
    tableRowClassName({row, rowIndex}) {
      let index = rowIndex;
      if (index % 2 == 0) {
        return 'warning-row'
      } else {
        return 'warning-col'
      }
    },
    addDict(){
      this.tabList=[{
        title:'添加字典',
        name:'addDict'
      }]
      this.tableTabsValue='addDict';
    },
    addCols(formName){
      let form = Array.isArray(this.$refs[formName]) ? this.$refs[formName][0] : this.$refs[formName];
      if (!form) {
        return false;
      }
      form.validate((valid) => {
        if (valid) {
          let params = this.addDictCols;
          this.$network.addDict(params).then(res=>{
            if(res.data.code=='200'){
              this.$message.success(res.data.message);
              this.tabList=[];
              this.tableTabsValue='dictList';
              this.findDictPage();
              this.addDictCols = {
                value:'',
                label:'',
                type:'',
                description:'',
                sort:'',
              }
            }else{
              //失败时提示并停留在当前新增页签，避免用户输入丢失
              this.$message.error(res.data.message || '添加字典失败');
            }
          }).catch(err=>{
            console.log(err);
          })
        } else {
          return false;
        }
      });
    },
    cancel(){
      this.tabList=[];
      this.tableTabsValue='dictList';
      this.addDictCols = {
        value:'',
        label:'',
        type:'',
        description:'',
        sort:'',
      }
    },
    findDict(){
      //调用后端接口，返回查询的数据

    },
    // [A-P1] 双模式：后端已 SQL 分页时翻页要重新请求；仍是全量返回时本地切页（见 utils/page.js）
    applyDictPage(){
      applyPage(this, { all: this.allRows, count: this.serverCount, page: this.dictPage, listKey: "dictList" });
    },
    sizeChange(val){
      this.dictPage.pageSize = val;
      this.dictPage.pageNo = 1;
      if (this.dictPage.serverPaged) { this.findDictPage({ keepPage: true }); return; }
      this.applyDictPage();
    },
    currentChange(val){
      this.dictPage.pageNo = val;
      if (this.dictPage.serverPaged) { this.findDictPage({ keepPage: true }); return; }
      this.applyDictPage();
    },
    //翻页按钮本身会触发 currentChange，这里只按当前页码重绘，不再发请求
    prevClick(){
      if (!this.dictPage.serverPaged) this.applyDictPage();
    },
    nextClick(){
      if (!this.dictPage.serverPaged) this.applyDictPage();
    },
    //字典类型下拉数据：只在初始化时请求一次，查询/翻页不再重复拉取
    loadTypes(){
      this.$network.findDictAllType().then(res=>{
        if(res.data.code=="200"){
          this.dictTypeList = res.data.data || [];
        }
      }).catch(err=>{
        console.log(err);
      })
    },
    findDictPage(opts){
      //默认回第 1 页（查询/增删改后），只有翻页保留当前页码
      if (!(opts && opts.keepPage)) {
        this.dictPage.pageNo = 1;
      }
      let params = {
        pageNo:this.dictPage.pageNo,
        pageSize:this.dictPage.pageSize,
        type:this.searchDict.type,
        condition:this.searchDict.condition,
      }
      this.loading = true;
      this.loadErr = null;
      this.$network.findDictPage(params).then(res=>{
        if(res.data.code=="200"){
          //后端已按 SQL 分页（findList 带 limit + findCount 回填总数），这里直接落地当前页
          this.allRows = (res.data.data && res.data.data.list) || [];
          this.serverCount = Number((res.data.data && res.data.data.count) || 0);
          this.applyDictPage();
        }else{
          this.loadErr = new Error(res.data.message || "字典列表获取失败");
        }
      }).catch(err=>{
        console.log(err);
        this.loadErr = err || new Error("字典列表获取失败");
      }).then(()=>{
        this.loading = false;
      })
    },
  },
  mounted() {
    //字典类型只拉一次，列表则走本地分页
    this.loadTypes();
    this.findDictPage();
  }
}
</script>

<style scoped>
/* float 会脱离文档流，表单高度不计入父级、下面的表格会顶上来；改 flex 行 */
.searchDict{
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3) var(--space-5);
  margin-bottom: var(--space-3);
  float: none;
}
.searchDict .el-form-item{
  margin: 0;
}
.addDictCols{
  width: 300px;
  margin-left: 100px;
}
.addBtn>*{
  margin: 0 30px;
}

.editBtn>*{
  margin: 0 50px;
}
</style>
