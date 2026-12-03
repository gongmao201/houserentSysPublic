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
      timer: null
    };
  },
  methods: {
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
    showMessage() {
      this.messageListVisible = !this.messageListVisible;
      this.$emit("showMessage");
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
  height: 60px;
  background-color: rgb(54, 52, 51);
}

.sysName {
  float: left;
  color: white;
  line-height: 60px;
  font-size: 25px;
}

.sysLogo {
  line-height: 70px;
  margin: 5px;
}

.userImg {
  float: right;
  margin: 10px 20px 10px 10px;
}

.user-name {
  height: 50px;
  font-size: 15px;
  color: white;
  line-height: 70px;
  float: right;
  margin-right: 30px;
}

.btn-bell {
  position: relative;
  width: 50px;
  height: 50px;
  text-align: center;
  border-radius: 15px;
  cursor: pointer;
  float: right;
  margin: 10px;
}

.btn-bell-badge {
  position: absolute;
  right: 0;
  top: -2px;
  width: 8px;
  height: 8px;
  border-radius: 4px;
  background: #f56c6c;
  color: #fff;
}

.btn-bell .el-icon-bell {
  color: #fff;
  font-size: 25px;
  margin: 10px;
}
</style>
