<template>
  <div class="login-page">
    <!-- 左侧品牌视觉区：纯样式，无逻辑 -->
    <div class="brand-panel">
      <div class="brand-head">
        <!-- [FIX-logo] 与顶栏同源：登录页右侧已有 brand-name 文本，这里只放方形图标标，
             避免把 240×80 的横版组合标塞进 56×56 方框（contain 后只剩一条小图形） -->
        <img
          v-if="!logoFailed"
          class="brand-logo"
          :src="picLocal + logoUrl"
          width="48"
          height="48"
          alt="系统 logo"
          @error="logoFailed = true"
        >
        <span v-else class="brand-logo brand-logo--fallback" aria-hidden="true">房</span>
        <div class="brand-name">房屋租赁管理系统</div>
      </div>
      <!-- [docs61-2.4] 左栏视觉锚点：3D 户型沙盘渲染图（本项目独有素材），
           替换原先 55% 大面积留白；加载失败自动隐藏，不留碎图 -->
      <figure v-if="!visualFailed" class="brand-visual">
        <img :src="loginVisual" alt="3D 空间漫游渲染：户型转三维，日照角度与室内灯光联动" @error="visualFailed = true">
        <figcaption>内置 3D 户型沙盘 · 日照角度与室内灯光联动</figcaption>
      </figure>
      <ul class="brand-points">
        <li><i class="el-icon-s-home"></i> 房源发布、审核与上下架</li>
        <li><i class="el-icon-s-tools"></i> 报修工单全流程闭环</li>
        <li><i class="el-icon-s-order"></i> 账单生成与线下核销</li>
        <li><i class="el-icon-s-opportunity"></i> AI 智能选房推荐</li>
      </ul>
      <div class="brand-foot">房屋租赁管理系统 · 管理端</div>
    </div>

    <!-- 右侧表单区：登录 / 注册 -->
    <div class="form-panel">
      <div class="form-box">
        <el-tabs v-model="option" class="login-tabs">
          <el-tab-pane label="账号登录" name="login">
            <h2 class="login-title">房屋租赁管理系统登录</h2>

            <el-alert
              v-if="loginError"
              type="error"
              :title="loginError"
              show-icon
              :closable="false"
              class="login-alert"
            ></el-alert>

            <el-form
              autocomplete="on"
              :model="loginForm"
              :rules="loginRules"
              ref="loginForm"
              label-position="left"
            >
              <el-form-item prop="username">
                <el-input
                  name="username"
                  type="text"
                  v-model="loginForm.username"
                  autocomplete="on"
                  placeholder="请输入用户名">
                  <span slot="prefix">
                    <i class="el-icon-user"></i>
                  </span>
                </el-input>
              </el-form-item>
              <el-form-item prop="password">
                <el-input
                  name="password"
                  :type="pwdType"
                  @keyup.enter.native="handleLogin"
                  v-model="loginForm.password"
                  autocomplete="on"
                  placeholder="请输入密码">
                  <span slot="prefix">
                    <i class="el-icon-lock"></i>
                  </span>
                  <span slot="suffix" @click="showPwd">
                    <i :class="pwdType === 'password' ? 'el-icon-view' : 'el-icon-key'"></i>
                  </span>
                </el-input>
              </el-form-item>
              <el-form-item class="remember-item">
                <el-checkbox v-model="rememberMe">记住登录状态（7 天）</el-checkbox>
              </el-form-item>
              <el-form-item>
                <el-button
                  class="login-submit"
                  type="primary"
                  :loading="loading"
                  @click.native.prevent="handleLogin"
                >登录</el-button>
              </el-form-item>
              <div class="funLink">
                <!-- [P3-03] 原「忘记密码？」是死入口（无任何后端接口），改为灰态并说明获取途径 -->
                <el-tooltip content="暂未开放自助找回，如需重置请联系管理员" placement="top">
                  <div class="forget forget-disabled">忘记密码？（暂未开放）</div>
                </el-tooltip>
                <div
                  class="newUser"
                  role="button"
                  tabindex="0"
                  aria-label="注册房东账号"
                  @click="toRegister"
                  @keydown.enter.prevent="toRegister"
                  @keydown.space.prevent="toRegister"
                >新用户？</div>
              </div>
            </el-form>
          </el-tab-pane>

          <el-tab-pane label="房东注册" name="register">
            <div class="registerTitle"><h2>注册房东账号</h2></div>
            <el-form autocomplete="on" :model="registerForm" :rules="registerRuleForm" ref="registerForm" status-icon>
              <el-form-item prop="loginName">
                <el-input
                  name="loginName"
                  type="text"
                  v-model="registerForm.loginName"
                  autocomplete="on"
                  placeholder="请输入登录名">
                  <span slot="prefix">
                    <i class="el-icon-s-check"></i>
                  </span>
                </el-input>
              </el-form-item>
              <el-form-item prop="registerUserName">
                <el-input
                  name="registerUserName"
                  type="text"
                  v-model="registerForm.registerUserName"
                  autocomplete="off"
                  placeholder="请输入用户名">
                  <span slot="prefix">
                    <i class="el-icon-user"></i>
                  </span>
                </el-input>
              </el-form-item>
              <el-form-item prop="mobile">
                <el-input
                  name="mobile"
                  type="text"
                  v-model.number="registerForm.mobile"
                  maxlength="11"
                  placeholder="请输入手机号">
                  <span slot="prefix">
                    <i class="el-icon-phone"></i>
                  </span>
                </el-input>
              </el-form-item>
              <el-form-item prop="registerPassword">
                <el-input
                  name="registerPassword"
                  type="password"
                  v-model="registerForm.registerPassword"
                  autocomplete="off"
                  placeholder="请输入密码">
                  <span slot="prefix">
                    <i class="el-icon-lock"></i>
                  </span>
                </el-input>
              </el-form-item>
              <el-form-item prop="passwordSure">
                <el-input
                  name="passwordSure"
                  type="password"
                  v-model="registerForm.passwordSure"
                  autocomplete="off"
                  placeholder="请再次输入密码">
                  <span slot="prefix">
                    <i class="el-icon-lock"></i>
                  </span>
                </el-input>
              </el-form-item>
              <div class="funBtn">
                <el-button type="primary" @click="registerUser('registerForm')">注册</el-button>
                <el-button @click="backLogin">返回</el-button>
              </div>
            </el-form>
          </el-tab-pane>
        </el-tabs>
      </div>
    </div>
  </div>
</template>

<script>
import {base} from "../config";
import loginVisual from "../assets/img/login-visual.jpg";

/**记住登录状态：只存登录名与过期时间，不存密码 */
const REMEMBER_KEY = "hrent_remember_login";
const REMEMBER_DAYS = 7;

export default {
  name: "Login",
  data() {
    var validateLoginName = (rule,value,callback)=>{
      if(value===''){
        callback(new Error('请输入登录名'))
      }else{
        //向后端发送请求，查询是否有这个登录名
        let params = {
          loginName:value
        }
        this.$network.findLoginName(params).then(res=>{
          if(res.data.code=='500'){
            callback(new Error(res.data.message))
          }else{
            callback();
          }
        }).catch(err=>{
          //网络异常必须回调，否则表单校验会一直挂起、注册按钮点了没反应
          console.log(err)
          callback();
        })
      }
    };
    var validatePass = (rule, value, callback) => {
      if (value === '') {
        callback(new Error('请输入密码'));
      } else {
        if (this.registerForm.registerPassword !== '') {
          this.$refs.registerForm.validateField('passwordSure');
        }
        callback();
      }
    };
    var validatePass2 = (rule, value, callback) => {
      if (value === '') {
        callback(new Error('请再次输入密码'));
      } else if (value !== this.registerForm.registerPassword) {
        callback(new Error('两次输入密码不一致!'));
      } else {
        callback();
      }
    };

    return {
      option:'login',
      picLocal:base.picLocal,
      logoUrl:"/default/system/loginLogoMark.png",
      logoFailed:false,
      loginVisual:loginVisual,
      visualFailed:false,
      loginForm: {
        username: "admin",
        password: ""
      },
      loginRules: {
        username: [
          { required: true, message: "请输入登录名", trigger: "blur" }
        ],
        password: [
          { required: true, message: "请输入密码", trigger: "blur" }
        ]
      },
      loading: false,
      loginError: "",
      rememberMe: false,
      pwdType: "password",
      registerForm:{
        loginName:'',
        registerUserName:'',
        mobile:'',
        registerPassword:'',
        passwordSure:'',
      },
      registerRuleForm:{
        passwordSure:[
          {validator:validatePass2, trigger: 'blur' }
        ],
        loginName:[
          {validator:validateLoginName, trigger:'blur'}
        ],
        mobile:[
          {required: true, message: "请输入电话号码", trigger:'blur'},
          {required: true, pattern:/^1\d{10}$/, message: "电话号码为11位",trigger: 'blur'}
        ],
        registerUserName:[
          {required:true, message:"请输入用户名", trigger:'blur'}
        ],
        registerPassword:[
          {validator:validatePass, trigger: 'blur' }
        ],

      }
    };
  },
  methods: {
    backLogin(){
      this.option='login';
    },
    //注册用户
    registerUser(formName){
      this.$refs.registerForm.validate((valid)=>{
        if(valid){
          //判断输入的两次密码是否一致
          if(this.registerForm.registerPassword!=this.registerForm.passwordSure){
            this.$message.error("两次输入的密码不一致");
            return;
          }
          let params = {
            loginName:this.registerForm.loginName,
            password:this.registerForm.registerPassword,
            mobile:this.registerForm.mobile,
            name:this.registerForm.registerUserName
          }
          //调用后台接口，新增用户（后端 sysCommon/register 固定注册为房东角色）
          this.$network.register(params).then(res=>{
            if(res.data.code=='200'){
              this.$message.success("注册成功")
              this.loginForm.username = this.registerForm.loginName;
              this.option='login';
            }else{
              this.$message.error(res.data.message || "注册失败");
            }
          }).catch(err=>{
            console.log(err)
          })
        }else{
          return false
        }
      })
    },
    //显示注册表单
    toRegister(){
      this.option='register';
    },
    showPwd() {
      if (this.pwdType === "password") {
        this.pwdType = "";
      } else {
        this.pwdType = "password";
      }
    },
    /**读取记住的登录名（7 天内有效），只回填账号，不回填密码 */
    restoreRememberedLogin() {
      try {
        const raw = JSON.parse(localStorage.getItem(REMEMBER_KEY) || "null");
        if (raw && raw.loginName && Number(raw.expireAt) > Date.now()) {
          this.loginForm.username = raw.loginName;
          this.rememberMe = true;
          return;
        }
        localStorage.removeItem(REMEMBER_KEY);
      } catch (e) {
        localStorage.removeItem(REMEMBER_KEY);
      }
    },
    saveRememberedLogin(loginName) {
      if (!this.rememberMe) {
        localStorage.removeItem(REMEMBER_KEY);
        return;
      }
      localStorage.setItem(REMEMBER_KEY, JSON.stringify({
        loginName: loginName,
        expireAt: Date.now() + REMEMBER_DAYS * 24 * 60 * 60 * 1000
      }));
    },
    /** [P1-08] 首次登录强制改密：原密码 + 新密码两次输入，成功后清标记 */
    forceChangePassword() {
      this.$prompt('当前账号仍在使用初始密码，请先输入【原密码】', '安全提示', {
        confirmButtonText: '下一步',
        cancelButtonText: '稍后',
        inputType: 'password'
      }).then(oldRes => {
        const oldPassword = oldRes.value || '';
        if (!oldPassword) {
          return;
        }
        this.$prompt('请输入【新密码】（至少 8 位）', '安全提示', {
          confirmButtonText: '提交',
          cancelButtonText: '稍后',
          inputType: 'password',
          inputValidator: value => (value && value.length >= 8) || '新密码至少 8 位'
        }).then(newRes => {
          this.$network.changePassword({ oldPassword: oldPassword, newPassword: newRes.value })
            .then(res => {
              if (res.data && res.data.code == '200') {
                this.$message.success('密码已更新');
                const cached = JSON.parse(localStorage.getItem('loginData') || '{}');
                cached.mustChangePassword = 0;
                localStorage.setItem('loginData', JSON.stringify(cached));
              } else {
                this.$message.error((res.data && res.data.message) || '改密失败');
              }
            })
            .catch(() => this.$message.error('改密失败，请稍后重试'));
        }).catch(() => {});
      }).catch(() => {});
    },

    handleLogin() {
      this.$refs.loginForm.validate(valid => {
        if (valid) {
          this.loading = true;
          this.loginError = "";
          let params = {
            loginName:this.loginForm.username,
            password:this.loginForm.password
          }
          // 统一走 JSON 登录接口（UserController.loginJson）；旧表单 user/login 保留但不再使用
          this.$network.loginJson(params)
            .then(res => {
              this.loading = false;
              let code = res.data.code;
              if(code == "200"){
                //必须先落 token 再跳转：Header 在 mounted 里就会带 token 请求 getLoginData
                this.$store.commit("setToken", res.data.data);
                localStorage.removeItem("loginData");
                this.saveRememberedLogin(this.loginForm.username);
                this.$router.push({
                  path:'workbench',
                })
                //访问后台，获取登录用户信息
                this.$network.getLoginData().then(res=>{
                  if(res.data.code==200){
                    localStorage.setItem("loginData",JSON.stringify(res.data.data));
                    // [P1-08] 初始口令（123456）登录后强制走一次改密，不阻塞跳转但会连续提示
                    if (res.data.data && Number(res.data.data.mustChangePassword) === 1) {
                      this.forceChangePassword();
                    }
                  }else{
                    this.$message.error("获取登录用户信息失败")
                  }
                }).catch(error=>{
                  console.log(error);
                })
              }else{
                // 存量登录接口返回 ResponseResult{code,data,message}，没有 traceId，只展示 message
                this.loginError = res.data.message || "登录失败";
              }
            })
            .catch(() => {
              this.loading = false;
              this.loginError = "网络异常，请稍后重试";
            });
        } else {
          // eslint-disable-next-line no-console
          console.log("参数验证不合法！");
          return false;
        }
      });
    }
  },
  beforeMount() {
    //在加载之前首先访问后台，获取图片访问地址
    this.$network.getBaseInfo().then(res=>{
      if(res.data.code=='200'){

      }
    })
    this.restoreRememberedLogin();
  }
};
</script>

<style scoped>
.login-page {
  display: flex;
  min-height: 100vh;
  min-width: var(--layout-min-width);
  background-color: var(--bg-page);
}

/* ---------- 左侧品牌区 ---------- */
.brand-panel {
  position: relative;
  flex: 0 0 50%;
  padding: var(--space-9) var(--space-8);
  color: var(--text-inverse);
  /* 深色端点走 design/tokens.json 的 brand.deep，组件里不写十六进制；
     [docs65-2.0.0] 叠一层左上角的柔光（--overlay-glow），让渐变不再是死板的斜向过渡 */
  background-image:
    radial-gradient(120% 90% at 18% 0%, var(--overlay-glow) 0%, transparent 62%),
    linear-gradient(150deg, var(--brand-deep) 0%, var(--brand-primary) 100%);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

.brand-head {
  display: flex;
  align-items: center;
  gap: var(--space-4);
}

.brand-logo {
  /* 方形图标标：48px 视觉尺寸 + contain，不再强撑白底方盒 */
  width: 48px;
  height: 48px;
  border-radius: var(--radius-card);
  object-fit: contain;
  display: block;
}

.brand-logo--fallback {
  background-color: var(--bg-card);
  color: var(--brand-primary);
  font-size: var(--font-h2);
  font-weight: 700;
  text-align: center;
  line-height: 48px;
}

.brand-name {
  font-size: var(--font-h1);
  font-weight: 600;
  line-height: 1.3;
}

/* [docs61-2.4] 左栏中部视觉锚点：渲染图吃掉原来的大面积留白，功能点贴底 */
.brand-visual {
  flex: 1;
  min-height: 0;
  margin: var(--space-6) 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: var(--space-3);
}

.brand-visual img {
  width: 100%;
  max-height: 46vh;
  object-fit: cover;
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-soft);
  display: block;
}

.brand-visual figcaption {
  font-size: var(--font-caption);
  opacity: 0.85;
  text-align: center;
}

/* [docs65-2.0.0] 功能点收进一块玻璃卡：左栏原本是「文字直接压在渐变上」，
   加一层 --overlay-glass + --overlay-stroke 后与右侧表单卡形成呼应 */
.brand-points {
  list-style: none;
  margin: 0;
  padding: var(--space-4) var(--space-5);
  font-size: var(--font-h2);
  line-height: 40px;
  background-color: var(--overlay-glass);
  border: 1px solid var(--overlay-stroke);
  border-radius: var(--radius-card);
}

.brand-points i {
  margin-right: var(--space-2);
}

.brand-foot {
  font-size: var(--font-caption);
  opacity: 0.8;
}

/* ---------- 右侧表单区 ---------- */
.form-panel {
  flex: 0 0 50%;
  background-color: var(--bg-page);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--space-8);
  box-sizing: border-box;
}

.form-box {
  width: 100%;
  max-width: 480px;
  padding: var(--space-9) var(--space-7);
  box-sizing: border-box;
  background-color: var(--bg-card);
  border: 1px solid var(--border-light);
  border-radius: var(--radius-card);
  /* [docs65-2.0.0] 登录页只有这一张卡，用浮动投影把它从画布上托起来 */
  box-shadow: var(--shadow-floating);
}

/* 登录 / 注册二选一：页签居中，切换只切面板，不清空已填账号 */
.login-tabs /deep/ .el-tabs__header {
  margin-bottom: var(--space-6);
}

.login-tabs /deep/ .el-tabs__nav-scroll {
  display: flex;
  justify-content: center;
}

.login-tabs /deep/ .el-tabs__item {
  font-size: var(--font-body);
}

.login-title {
  margin: 0 0 var(--space-6);
  font-size: var(--font-h1);
  font-weight: 600;
  color: var(--text-primary);
  text-align: center;
}

.login-alert {
  margin-bottom: var(--space-4);
}

.remember-item {
  margin-bottom: var(--space-4);
}

.login-submit {
  width: 100%;
  min-height: var(--touch-min);
  font-size: var(--font-h2);
}

.funLink {
  display: flex;
  justify-content: space-between;
  margin-top: var(--space-2);
}

.funLink > div {
  font-size: var(--font-caption);
  color: var(--text-muted);
}

.newUser {
  cursor: pointer;
  color: var(--brand-primary);
  border-radius: var(--radius-xs);
}

.newUser:hover {
  color: var(--brand-primary-hover);
}

.newUser:focus-visible {
  outline: none;
  box-shadow: var(--shadow-focusRing);
}

.registerTitle h2 {
  margin: 0 0 var(--space-6);
  font-size: var(--font-h1);
  font-weight: 600;
  color: var(--text-primary);
  text-align: center;
}

.funBtn {
  display: flex;
  gap: var(--space-3);
}

.funBtn .el-button {
  flex: 1;
}

/* [P3-03] 死入口灰态：不可点击，明确告知获取途径 */
.forget-disabled {
  color: var(--text-muted);
  cursor: not-allowed;
}
</style>
