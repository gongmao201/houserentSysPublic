<template>
  <div class="Header">
    <el-image
      style="width: 50px; height: 50px;float: left"
      :src="picLocal + sysLogoUrl"
      class="sysLogo"
    ></el-image>
    <div class="sysName">{{ sysName }}</div>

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

    <div class="userImg">
      <div>
        <el-avatar :src="userImg"></el-avatar>
      </div>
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
      <!--      <span class="btn-bell-badge" v-if="message"></span>-->
    </div>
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
      //原来写死 /agency-1.png，仓库内没有该文件（404）；系统 logo 实际由 /images/default/system/ 提供
      sysLogoUrl: "/default/system/loginLogo.png",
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
.Header {
  width: 100%;
  height: var(--header-height);
  background-color: var(--bg-card);
  border-bottom: 1px solid var(--border-base);
  box-sizing: border-box;
}

.sysName {
  float: left;
  color: var(--text-primary);
  line-height: var(--header-height);
  font-size: var(--font-h1);
  font-weight: 600;
}

.sysLogo {
  line-height: var(--header-height);
  margin: 3px;
}

.userImg {
  float: right;
  margin: 8px 20px 8px 10px;
}

.user-name {
  font-size: var(--font-body);
  color: var(--text-secondary);
  line-height: var(--header-height);
  float: right;
  margin-right: 30px;
  cursor: pointer;
}

.btn-bell {
  position: relative;
  width: 48px;
  height: 48px;
  text-align: center;
  border-radius: var(--radius-card);
  cursor: pointer;
  float: right;
  margin: 4px;
}

/* 适老开关：44×44 起，触控设备 48×48；不与用户菜单抢位置 */
.a11y-toggle {
  float: right;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 40px;
  min-width: 72px;
  margin: 8px 4px;
  padding: 0 10px;
  border: 1px solid var(--border-base);
  border-radius: var(--radius-btn);
  background: var(--bg-card);
  color: var(--text-secondary);
  font-size: var(--font-caption);
  cursor: pointer;
}

.a11y-toggle.is-on {
  border-color: var(--brand-primary);
  color: var(--brand-primary);
  background: var(--brand-primary-soft);
}

@media (pointer: coarse), (max-width: 1024px) {
  .a11y-toggle {
    height: var(--touch-min);
    min-width: 80px;
    margin: 4px;
  }
  .btn-bell {
    width: var(--touch-min);
    height: var(--touch-min);
  }
}

.btn-bell:hover {
  background-color: var(--bg-hover);
}

.btn-bell-badge {
  position: absolute;
  right: 0;
  top: -2px;
  width: 8px;
  height: 8px;
  border-radius: var(--radius-tag);
  background: var(--color-danger);
  color: var(--text-inverse);
}

.btn-bell .el-icon-bell {
  color: var(--text-secondary);
  font-size: var(--font-xl);
  margin: 10px;
}
</style>
