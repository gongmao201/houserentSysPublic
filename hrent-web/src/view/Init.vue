<template>
  <el-container class="app-shell">
    <el-header>
      <Header v-on:showPersonInfo="showPersonInfo" ref="header"></Header>
    </el-header>
    <el-container>
      <el-aside :width="asideWidth">
        <MyMenu :collapse="sidebarCollapsed"></MyMenu>
      </el-aside>
      <el-main>
        <div class="page-container">
          <!-- [docs65-2.0.0] 路由切换统一淡入（motion.css 已定义 .page-fade-*，并带 reduced-motion 降级）；
               key 用 $route.path，保证切页面时旧页先淡出、新页再淡入，不会两个页面同时在屏上 -->
          <transition name="page-fade" mode="out-in">
            <router-view :key="$route.path" />
          </transition>
        </div>
        <el-dialog title="个人信息" :visible.sync="personInfoVisible" width="50%" :close-on-click-modal="false" :close-on-press-escape="false">
          <div class="personInfo">
            <div class="infoImg">
              <el-image :src="picLocal+''+person.headUrl" style="width: 200px;height: 200px;"></el-image>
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
            <div class="otherInfo">
              <el-form :inline="true" :model="person" size="mini" class="person" ref="person" :rules="personRules">
                <el-form-item label="用户id：" prop="id" class="is-required">
                  <el-input v-model="person.id" autocomplete="off" disabled></el-input>
                </el-form-item>
                <el-form-item label="用户名：" prop="name" class="is-required">
                  <el-input v-model="person.name" autocomplete="off" maxLength="20"></el-input>
                </el-form-item>
                <el-form-item label="登录名：" prop="loginName" class="is-required">
                  <el-input v-model="person.loginName" autocomplete="off"></el-input>
                </el-form-item>
                <el-form-item label="角色：" prop="role" class="is-required">
                  <el-select v-model="person.role" placeholder="请选择角色" >
                    <el-option v-for="item in roleList" :value="item.id" :label="item.label" :key="item.id" disabled></el-option>
                  </el-select>
                </el-form-item>
                <el-form-item label="性别：" prop="sex" class="is-required">
                  <el-select v-model="person.sex" placeholder="请选择性别">
                    <el-option v-for="item in sexList" :value="item.id" :label="item.name" :key="item.id"></el-option>
                  </el-select>
                </el-form-item>
                <el-form-item label="邮箱：" prop="email" class="is-required">
                  <el-input v-model="person.email" autocomplete="off"></el-input>
                </el-form-item>
                <el-form-item label="手机号：" :label-width="formLabelWidth" prop="mobile" class="is-required">
                  <el-input maxlength="11" v-model.number="person.mobile" style="width: 150px"></el-input>
                </el-form-item>
                <el-form-item label="出生日期" prop="birthday" class="is-required">
                  <el-date-picker v-model="person.birthday"
                                  style="width: 150px"
                                  value-format="yyyy-MM-dd"

                                  placeholder="选择出生日期">

                  </el-date-picker>
                </el-form-item>
              </el-form>
              <div slot="footer" class="dialog-footer">
                <el-button @click="personInfoVisible = false" size="mini">取 消</el-button>
                <el-button type="primary" @click="updateUser('person')"  size="mini">确 定</el-button>
              </div>
            </div>
          </div>
        </el-dialog>
        <!--
          消息弹窗已移除：消息升级为独立页面 /messageCenter，
          顶栏铃铛与侧边栏都会跳过去，那里才有趋势与分类统计。
        -->
      </el-main>
    </el-container>
  </el-container>
</template>

<script>

import Header from "../components/common/Header";
import MyMenu from "../components/common/MyMenu";
import {base} from "../config";

export default {
  name: "Home",
  components: {Header, MyMenu},
  data(){
    return{
      sidebarCollapsed: false,
      picLocal:base.picLocal,
      formLabelWidth:"120",
      uploadHead:base.baseUrl+'/user/uploadHead',
      uploadHeaders:{},
      personInfoVisible:false,
      person:{
        headUrl: '/default/head/head.png'
      },
      //查询出来的头像地址，用于做比较，如果头像没有变化，那么就不修改头像信息
      orginPicUrl:'',
      personRules:{
        name:[
          {required:true,message:"请输入用户名",trigger:'blur'}
        ],
        loginName:[
          {required:true,message:"请输入登录名",trigger:'blur'}
        ],
        email:[
          {required:true,message:"请输入邮箱",trigger:'blur'},
          {required:true, pattern:/^([a-zA-Z0-9_-])+@([a-zA-Z0-9_-])+(.[a-zA-Z0-9_-])+/, message: "请输入正确格式的邮箱",trigger: 'blur' }
        ],
        role:[
          {required:true,message:"请选择角色",trigger:'change'}
        ],
        sex:[
          {required:true,message:"请选择性别",trigger:'change'}
        ],
        mobile:[
          {required: true,message: "请输入电话号码",trigger:'blur'},
          {required: true,pattern:/^1\d{10}$/, message: "电话号码为11位",trigger: 'blur'}
        ],
        birthday:[
          {required: true,message:"请选择出生日期",trigger:'change'},
        ]
      },
      roleList:[

      ],
      sexList:[
        {
          id:'0',
          name:'男'
        },
        {
          id:'1',
          name:'女'
        },
      ],
      defaultHeadUrl:base.picLocal+'/default/head/head.png'
    }
  },
  computed:{
    asideWidth(){
      return this.sidebarCollapsed ? '64px' : '220px';
    }
  },
  methods:{
    /**1024 及以下自动折叠侧栏；1280 设计基线以上保持 220px */
    applyLayout(){
      const width = window.innerWidth || document.documentElement.clientWidth || 1280;
      this.sidebarCollapsed = width <= 1024;
    },
    showPersonInfo(id){
      if(!id){
        this.$message.warning("登录信息尚未加载完成，请稍后再试");
        return;
      }
      this.personInfoVisible=true;
      //向后端发送请求，获取用户信息
      let params = {
        id:id
      }
      this.$network.getUser(params).then(res=>{
        const data = res.data && res.data.data;
        if(!data){
          this.$message.error(res.data.message || "获取用户信息失败");
          this.personInfoVisible = false;
          return;
        }
        this.person = data;
        this.person.role = this.person.role===null||this.person.role===undefined ? '' : this.person.role + "";
        this.person.password = "";
        // 先判空再决定头像地址：原实现先 +"" 再判 null，等于永远判不到 null
        this.person.headUrl = this.person.headUrl || '/default/head/head.png';
        this.orginPicUrl = this.person.headUrl;
        //生日回填成 yyyy-MM-dd 字符串，配合 el-date-picker 的 value-format
        this.person.birthday = this.formatDay(this.person.birthday);
      })
    },
    formatDay(value){
      if(!value){ return ''; }
      if(typeof value === 'string'){ return value.slice(0,10); }
      const d = new Date(value);
      if(isNaN(d.getTime())){ return ''; }
      const m = d.getMonth()+1;
      const day = d.getDate();
      return d.getFullYear()+'-'+(m<10?'0'+m:m)+'-'+(day<10?'0'+day:day);
    },
    updateUser(formName){
      //验证表单合法性
      this.$refs[formName].validate((valid) => {
        if(valid){
          let roleStr = "";
          //向后端发送请求，修改用户（角色名取字典的 label，字典项没有 name 字段）
          this.roleList.forEach(i=>{
            if(i.value==this.person.role){
              roleStr = i.label;
            }
          })
          //判断用户的头像是否改变
          let headUrl = '';
          if(this.orginPicUrl != this.person.headUrl){
            headUrl = this.person.headUrl;
          }
          let params = {
            id:this.person.id,
            name:this.person.name,
            loginName:this.person.loginName,
            role:this.person.role,
            roleStr:roleStr,
            sex:this.person.sex,
            email:this.person.email,
            mobile:this.person.mobile,
            headUrl:headUrl
          }
          //生日统一按 yyyy-MM-dd 字符串提交（后端没有 @DateTimeFormat，Date 对象会绑定失败）
          if(this.person.birthday){
            params.birthday = this.formatDay(this.person.birthday);
          }
          this.$network.updateUser(params).then(res=>{
            if(res.data.code=='200'){
              this.$message.success("修改成功！");
              this.personInfoVisible=false;
              //修改标题的信息
              this.$refs.header.getLoginData();
            }else{
              this.$message.error(res.data.message || "修改失败");
            }
          })
        }
      });
    },
    uploadSuccess(response, file, fileList){
      if(response.code=="200"){
        this.person.headUrl = response.data;
        fileList=[];
      }else{
        this.$message.error("上传失败！");
      }
    },
    beforeUpload(){
      if (localStorage.getItem('token')) {
        this.uploadHeaders.token = localStorage.getItem('token');
      }
      // console.log(localStorage.getItem('token'));

    },
  },
  beforeMount() {
    //从字典中取出角色信息
    let params = {
      type:'hrent_role_type'
    }
    this.$network.findAllJson(params).then(res=>{
      this.roleList = res.data.data
    }).catch(err=>{
      console.log(err)
    })
  },
  mounted() {
    this.applyLayout();
    window.addEventListener('resize', this.applyLayout);
    // 侧栏高度不再用 innerHeight-56 手算：改由 .app-shell 的 100vh + flex 分配，
    // 避免窗口缩放后行内高度与视口不一致（多出半截滚动区）
  },
  beforeDestroy() {
    window.removeEventListener('resize', this.applyLayout);
  }
}
</script>

<style scoped>
/* 设计基线 1280，最低支持 1024：≤1024 时侧栏折叠为 64px，内容区自适应 */
.app-shell{
  /* 1280 是设计基线，不是最小宽度：1024 必须能完整放下，否则整页横向滚动 */
  min-width: 0;
  /* 视口锁定：整页固定一屏，纵向滚动只允许发生在 el-main 内 */
  height: 100vh;
  overflow: hidden;
}

/* 大屏内容上限 1440，居中留白；小屏自动铺满 */
.page-container{
  width: 100%;
  max-width: var(--content-max-width);
  margin: 0 auto;
}

@media (max-width: 1024px) {
  .el-main{
    padding: var(--space-4);
  }
}

/* 顶栏固定高度，内容区吃掉剩余高度（不再用 innerHeight-56 手算，避免缩放后错位） */
.app-shell > .el-header{
  flex: 0 0 var(--header-height);
}

.app-shell > .el-container{
  flex: 1 1 auto;
  min-height: 0;
  height: auto !important;
  overflow: hidden;
}

.el-header{
  padding: 0;
  height: var(--header-height) !important;
}

.el-aside{
  /* [docs65-2.0.0] 深墨蓝侧栏：底色交给 element-overrides.css 的菜单变量，这里只做外壳 */
  background: linear-gradient(180deg, var(--sidebar-bg) 0%, var(--sidebar-bg-deep) 100%);
  margin: 0;
  padding: 0;
  border-right: 0;
  box-shadow: var(--shadow-sidebar);
  height: 100% !important;
  /* 菜单超长时只在侧栏内滚动，不把整页顶高 */
  overflow-y: auto;
  overflow-x: hidden;
  scrollbar-width: thin;
}

.el-main{
  background-color: var(--bg-page);
  height: 100%;
  /* [docs65-2.0.0] 画布内边距从 Element 默认 20px 抬到 24px，与卡片 12px 圆角成套 */
  padding: var(--space-6);
  /* 页面唯一滚动容器：纵向 auto、横向隐藏（内容按 1280 下限排布，不该横向滚） */
  overflow-y: auto;
  overflow-x: hidden;
}

.el-footer{
  position: absolute;
  bottom: 0;
  margin-bottom: 0;
}
.el-container{
  height: 100% !important;
}
.el-image__inner{
  width: 200px;
  height: 200px;
}
.infoImg{
  width: 400px;
  height: 200px;
  display: flex;
  float: left;
}

.personInfo{
  display: flex;
}

.dialog-footer{
  margin: 20px 30px;
}

.messageList{
  height: 550px;
}


.messageTitle{
  font-size: var(--font-h2);
  font-weight: 600;
  color: var(--text-primary);
}

.messageTime{
  font-size: var(--font-caption);
  text-align: right;
}

.allMessage{
  max-height: 500px;
  /* 原来用 overflow:scroll，内容没超出也会常驻一条滚动条；改 auto 只在需要时出现 */
  overflow-y: auto;
  overflow-x: hidden;
}

.title{
  font-size: var(--font-h2);
  font-weight: 600;
  color: var(--text-primary);
}

.time{
  font-size: var(--font-caption);
  text-align: right;
}

</style>
