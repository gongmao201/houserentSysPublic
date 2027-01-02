<template>
  <!--
    [docs65-2.0.0] 顶栏由 float 布局改成 flex：原来四个右侧元素靠 float:right 排，
    DOM 顺序与视觉顺序相反（用户名被挤到最右、铃铛在最左），且任何换行/溢出都会错位。
    现在视觉顺序 = DOM 顺序：Logo → 系统名 → …… → 铃铛 → 适老开关 → 头像 → 用户名。
  -->
  <div class="Header">
    <!-- [FIX-logo] 横版组合标（240×80，含文字）被塞进 50×50 方框会压变形，
         顶栏只用方形图标标，产品名由 .sysName 以真实文本渲染（更清晰、可主题化）；
         资源加载失败时降级成 CSS 绘制的字面标，不再出现浏览器裂图 -->
    <img
      v-if="!logoFailed"
      class="sysLogo"
      :src="picLocal + sysLogoUrl"
      width="34"
      height="34"
      alt=""
      @error="logoFailed = true"
    />
    <span v-else class="sysLogo sysLogo--fallback" aria-hidden="true">房</span>
    <div class="sysName">{{ sysName }}</div>

    <div class="Header__spacer"></div>

    <!--消息中心-->
    <div class="btn-bell">
      <el-badge
        :value="message"
        :max="99"
        class="item"
        @click.native="showMessage"
      >
        <el-tooltip
          effect="dark"
          :content="message ? `有${message}条未读消息` : `消息中心`"
          placement="bottom"
        >
          <i class="el-icon-bell"></i>
        </el-tooltip>
      </el-badge>
    </div>

    <!--适老模式：正文 16px ↔ 18px，状态持久化-->
    <button
      type="button"
      class="a11y-toggle"
      :class="{ 'is-on': largeText }"
      :aria-pressed="largeText ? 'true' : 'false'"
      :title="largeText ? '切换为标准字号（16px）' : '切换为适老字号（18px）'"
      @click="toggleA11y"
    >
      <i class="el-icon-zoom-in"></i><span>{{ largeText ? '标准' : '适老' }}</span>
    </button>

    <div class="userImg">
      <!-- 头像图 404 时 el-avatar 会渲染默认插槽：给姓名首字，别再只剩一个灰圆 -->
      <el-avatar :src="userImg"><span class="userImg__initial">{{ userInitial }}</span></el-avatar>
    </div>

    <el-dropdown class="user-name" trigger="click" @command="handleCommand">
      <span class="el-dropdown-link">
        {{ userName }} <i class="el-icon-caret-bottom"></i>
      </span>
      <el-dropdown-menu slot="dropdown">
        <a target="_blank">
          <el-dropdown-item @click.native="showPersonInfo"
            >个人信息</el-dropdown-item
          >
        </a>
        <!-- <a href="" target="_blank">
          <el-dropdown-item></el-dropdown-item>
        </a> -->
        <el-dropdown-item divided command="loginout">退出登录</el-dropdown-item>
      </el-dropdown-menu>
    </el-dropdown>
  </div>
</template>

<script>
import { base } from "../../config";
import { v2 } from "../../network/v2";

export default {
  // 组件的名称
  title: "",
  name: "Header",
  data() {
    return {
      picLocal: base.picLocal,
      sysName: "房屋租赁管理系统",
      //横版组合标是 /default/system/loginLogo.png（240×80，自带产品名）；
      //顶栏改用同源裁切出的方形图标标，避免被 50×50 方框压变形
      sysLogoUrl: "/default/system/loginLogoMark.png",
      logoFailed: false,
      message: 0,
      userName: "",
      userId: "",
      personInfoVisible: false,
      messageListVisible: true,
      userImg: base.picLocal + "/default/head/head.png",
      largeText: false,
      timer: null
    };
  },
  computed: {
    /**头像兜底文字：取姓名首字（登录信息未回填时给「用」） */
    userInitial: function () {
      const text = String(this.userName || "").trim();
      return text ? text.charAt(0) : "用";
    }
  },
  methods: {
    /**适老模式只切 token（正文 18px、热区 52px），不复制一套页面*/
    applyA11y() {
      this.largeText = localStorage.getItem("hrent_a11y") === "large";
      document.documentElement.setAttribute(
        "data-a11y",
        this.largeText ? "large" : "standard"
      );
    },
    toggleA11y() {
      this.largeText = !this.largeText;
      localStorage.setItem("hrent_a11y", this.largeText ? "large" : "standard");
      this.applyA11y();
    },
    handleCommand(command) {
      if (command == "loginout") {
        this.loginout();
      }
    },
    /**
     * 退出登录：先让后端把 token 写入吊销名单（Redis 不可用时后端会返回 revoked=false），
     * 无论成功失败都要清掉本地登录态，避免“已退出但 token 仍可用”。
     */
    loginout() {
      const finish = () => {
        localStorage.removeItem("loginData");
        localStorage.removeItem("token");
        if (this.$store) {
          this.$store.commit("delToken");
        }
        this.$router.push("/login");
      };
      v2.logout()
        .then(res => {
          if (res && res.revoked === false) {
            console.warn("后端未吊销 token（Redis 降级），已丢弃本地登录态");
          }
        })
        .catch(err => {
          console.warn("退出登录接口失败，仍清除本地登录态", err);
        })
        .then(finish, finish);
    },
    showPersonInfo() {
      if (!this.userId) {
        this.$message.warning("登录信息尚未加载完成，请稍后再试");
        return;
      }
      this.personInfoVisible = !this.personInfoVisible;
      this.$emit("showPersonInfo", this.userId);
    },
    /**
     * 消息入口：跳转到独立的消息中心页面。
     * 原来这里弹的是 Init.vue 里的弹窗列表，消息一多就没法看趋势和分类，
     * 现在统一到 /messageCenter（工作台与侧边栏也能进）。
     */
    showMessage() {
      if (this.$route && this.$route.path !== "/messageCenter") {
        this.$router.push("/messageCenter");
      }
    },
    /**头像地址：null/空 回落到系统默认头像（base.picLocal 已含 /hrent/images 前缀） */
    headSrc(headUrl) {
      if (!headUrl) {
        return this.picLocal + "/default/head/head.png";
      }
      if (/^http(s)?:\/\//.test(headUrl)) {
        return headUrl;
      }
      if (String(headUrl).indexOf("/images/") === 0) {
        return base.baseUrl + headUrl;
      }
      return this.picLocal + headUrl;
    },
    //重新获取数据
    getLoginData() {
      //向后端发送请求，获取登录数据
      this.$network
        .getLoginData()
        .then(res => {
          if (res.data.code == 200 && res.data.data) {
            localStorage.setItem("loginData", JSON.stringify(res.data.data));
            //写进 store，页面里的角色判断（computed/method）才能响应式更新
            if (this.$store) {
              this.$store.commit("setUser", res.data.data);
            }
          } else {
            this.$message.error("获取登录用户信息失败");
            return;
          }
          let loginUser = JSON.parse(localStorage.getItem("loginData"));
          if (!loginUser) {
            return;
          }
          this.userName = loginUser.name;
          this.userImg = this.headSrc(loginUser.headUrl);
          this.userId = loginUser.id;
        })
        .catch(error => {
          console.log(error);
        });
    },
    getMessageCount() {
      this.$network
        .getNewCount()
        .then(res => {
          this.message = res.data.data;
        })
        .catch(err => {
          console.log(err);
        });
    }
  },
  created() {
    //登录之后从localStorage中获取数据
    this.applyA11y();
  },
  mounted() {
    //向后端发送请求，获取登录用户的数据
    this.getLoginData();
    //每隔一分钟刷新一次未读消息数；计时器存在组件里，销毁时必须清掉
    this.getMessageCount();
    this.timer = window.setInterval(() => {
      this.getMessageCount();
    }, 1000 * 60);
  },
  beforeDestroy() {
    if (this.timer) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }
};
</script>

<style scoped>
/*
 * [docs65-2.0.0] 顶栏改 flex：左右两组靠 .Header__spacer 撑开，垂直一律 align-items:center，
 * 不再需要 float + margin + line-height 三件套去凑垂直居中。
 */
.Header {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  width: 100%;
  height: var(--header-height);
  padding: 0 var(--space-3) 0 var(--space-4);
  background-color: var(--bg-card);
  border-bottom: 1px solid var(--border-light);
  box-shadow: var(--shadow-header);
  box-sizing: border-box;
}

.Header__spacer {
  flex: 1 1 auto;
}

.sysLogo {
  flex: 0 0 auto;
  width: 34px;
  height: 34px;
  object-fit: contain;
  display: block;
}

.sysLogo--fallback {
  /* 资源缺失时的降级：保持同一尺寸与圆角，视觉上不留空洞 */
  background-color: var(--brand-primary);
  color: var(--text-inverse);
  border-radius: var(--radius-card);
  font-size: var(--font-body);
  font-weight: 600;
  text-align: center;
  line-height: 34px;
}

.sysName {
  flex: 0 1 auto;
  min-width: 0;
  color: var(--text-primary);
  font-size: var(--font-h1);
  font-weight: 600;
  line-height: 1.4;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.btn-bell {
  position: relative;
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border-radius: var(--radius-btn);
  cursor: pointer;
}

.btn-bell:hover {
  background-color: var(--bg-hover);
}

.btn-bell .el-icon-bell {
  color: var(--text-secondary);
  font-size: var(--font-xl);
}

/* 适老开关：胶囊样式；触控设备放大到热区尺寸 */
.a11y-toggle {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-1);
  height: 36px;
  min-width: 72px;
  padding: 0 var(--space-3);
  border: 1px solid var(--border-base);
  border-radius: var(--radius-pill);
  background: var(--bg-card);
  color: var(--text-secondary);
  font-size: var(--font-caption);
  cursor: pointer;
}

.a11y-toggle:hover {
  background-color: var(--bg-hover);
}

.a11y-toggle.is-on {
  border-color: var(--brand-primary);
  color: var(--brand-primary);
  background: var(--brand-primary-soft);
}

.userImg {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
}

/* 头像加载失败时的姓名首字：顶栏圆头像里居中，字色跟着品牌色走 */
.userImg__initial {
  font-size: var(--font-caption);
  line-height: 1;
  color: var(--brand-primary, #0b6ef8);
}

.user-name {
  flex: 0 0 auto;
  font-size: var(--font-body);
  color: var(--text-secondary);
  cursor: pointer;
  white-space: nowrap;
}

.user-name .el-dropdown-link {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
}

@media (pointer: coarse), (max-width: 1024px) {
  .a11y-toggle {
    height: var(--touch-min);
    min-width: 80px;
  }
  .btn-bell {
    width: var(--touch-min);
    height: var(--touch-min);
  }
}
</style>
