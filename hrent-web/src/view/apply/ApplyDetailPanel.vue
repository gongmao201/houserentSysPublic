<template>
  <div class="apply-detail-page">
    <div class="detail-topbar">
      <div class="breadcrumb">
        房源管理<span class="sep">/</span>租房申请<span class="sep">/</span><span class="current">申请详情</span>
      </div>
      <div class="topbar-actions">
        <el-button type="text" icon="el-icon-arrow-left" class="back-link" @click="$emit('back')">返回列表</el-button>
      </div>
    </div>

    <div class="detail-grid">
      <main class="main-column">
        <!-- 图集：16:9 主图 + 计数 + 缩略图 -->
        <section class="card gallery-card surface">
          <div class="gallery" @mouseenter="hovering = true" @mouseleave="hovering = false">
            <div class="hero">
              <img :src="activeImage" :alt="houseTitle" class="hero-img" />
              <button
                v-if="images.length > 1"
                class="hero-nav prev"
                :class="{ visible: hovering }"
                aria-label="上一张"
                @click="prevImage"
              >
                <i class="el-icon-arrow-left"></i>
              </button>
              <button
                v-if="images.length > 1"
                class="hero-nav next"
                :class="{ visible: hovering }"
                aria-label="下一张"
                @click="nextImage"
              >
                <i class="el-icon-arrow-right"></i>
              </button>
              <div class="photo-count">{{ currentIndex + 1 }} / {{ images.length }}</div>
            </div>

            <div class="thumbs" v-if="images.length > 1">
              <button
                v-for="(pic, index) in images"
                :key="pic.id || index"
                class="thumb"
                :class="{ active: index === currentIndex }"
                @click="currentIndex = index"
              >
                <img :src="imageUrl(pic)" :alt="'房源图 ' + (index + 1)" />
              </button>
            </div>
          </div>

          <!-- 信息头：标题 / 地址 / 标签，与图集同卡，形成页面主视觉 -->
          <div class="house-head">
            <h1 class="house-title">{{ houseTitle }}</h1>
            <div class="house-subtitle">{{ houseSubtitle }}</div>
            <div class="house-address">
              <i class="el-icon-location-outline"></i>
              <span>{{ fullAddress }}</span>
            </div>
            <div class="tag-list">
              <span v-for="tag in tags" :key="tag" class="tag-pill">{{ tag }}</span>
              <span v-if="!tags.length" class="tag-pill muted-pill">暂无标签</span>
            </div>
          </div>
        </section>

        <!-- 房源描述 -->
        <section class="card section-card surface">
          <div class="detail-section-head">
            <h2 class="section-title">房源描述</h2>
          </div>
          <p class="section-text">{{ houseDescribe }}</p>
        </section>

        <!-- 基础信息：2×3 图标网格 -->
        <section class="card section-card surface">
          <div class="detail-section-head">
            <h2 class="section-title">基础信息</h2>
          </div>
          <div class="info-grid">
            <div v-for="item in infoItems" :key="item.label" class="info-item">
              <div class="info-icon surface--inset"><i :class="item.icon"></i></div>
              <div class="info-body">
                <div class="info-label">{{ item.label }}</div>
                <div class="info-value">{{ item.value }}</div>
              </div>
            </div>
          </div>
        </section>

        <!-- 地图 / 周边 -->
        <section class="card section-card surface">
          <div class="detail-section-head">
            <h2 class="section-title">地图 · 周边设施</h2>
          </div>
          <div class="map-panel">
            <div class="map-grid"></div>
            <div class="map-road road-a"></div>
            <div class="map-road road-b"></div>
            <div class="map-pin"><i class="el-icon-location"></i></div>
            <div class="map-badge">位置示意</div>
            <div class="map-label">
              <i class="el-icon-location-outline"></i>
              <span>{{ fullAddress }}</span>
            </div>
          </div>
          <div class="nearby-note">
            <i class="el-icon-info"></i>
            <span>周边设施信息待接入，实际以房源现场为准。</span>
          </div>
        </section>
      </main>

      <aside class="side-column">
        <!-- 价格与主操作：页面第一视觉焦点 -->
        <section class="card price-card surface">
          <div class="price-kicker">月租金</div>
          <div class="price-line">
            <span class="currency">¥</span><span class="price">{{ priceText }}</span><span class="price-unit">/ 月</span>
          </div>
          <div class="deposit-line">{{ depositText }}</div>

          <div class="price-divider"></div>

          <div v-if="canApprove && isPending" class="action-stack">
            <!-- [P1-09] loading + disabled：慢网络下不会重复发审批请求 -->
            <el-button type="primary" class="action-primary" :loading="busy" :disabled="busy" @click="$emit('approve')">审核通过</el-button>
            <el-button class="action-secondary" :disabled="busy" @click="$emit('reject')">驳回</el-button>
          </div>
          <div v-else class="action-note surface--inset">
            <i class="el-icon-info"></i>
            <span>{{ actionNote }}</span>
          </div>

          <div class="price-divider"></div>

          <div class="summary-list">
            <div class="summary-row">
              <span class="summary-label">当前状态</span>
              <span class="status-badge" :class="statusClass">{{ statusLabel }}</span>
            </div>
            <div class="summary-row">
              <span class="summary-label">申请单号</span>
              <code class="mono">{{ applyId }}</code>
            </div>
            <div class="summary-row">
              <span class="summary-label">提交时间</span>
              <code class="mono">{{ submitTime }}</code>
            </div>
            <div class="summary-row">
              <span class="summary-label">申请租期</span>
              <span class="summary-value">{{ rentPeriod }}</span>
            </div>
          </div>
        </section>

        <!-- 申请人 -->
        <section class="card applicant-card surface">
          <div class="detail-section-head">
            <h2 class="section-title">申请人</h2>
          </div>
          <div class="applicant">
            <div class="avatar">{{ applicantInitial }}</div>
            <div class="applicant-main">
              <div class="applicant-name">{{ applicantName }}</div>
              <div class="applicant-meta">{{ applicantMeta }}</div>
            </div>
          </div>
          <div class="contact-list">
            <div class="contact-row"><i class="el-icon-mobile-phone"></i><span>{{ applicantMobile || '未填写手机号' }}</span></div>
            <div v-if="applicantEmail" class="contact-row"><i class="el-icon-message"></i><span>{{ applicantEmail }}</span></div>
          </div>
        </section>
      </aside>
    </div>

    <!-- 申请记录：状态徽章 + 时间轴 -->
    <section class="card timeline-card surface">
      <div class="timeline-head">
        <div>
          <h2 class="section-title">申请记录</h2>
          <div class="timeline-sub">提交 → 审核 → 结果</div>
        </div>
        <div class="timeline-applicant">
          <div class="avatar small">{{ applicantInitial }}</div>
          <div>
            <div class="timeline-name">{{ applicantName }}</div>
            <div class="timeline-time">{{ submitTime }}</div>
          </div>
          <span class="status-badge" :class="statusClass">{{ statusLabel }}</span>
        </div>
      </div>

      <div class="timeline">
        <div v-for="(step, index) in timeline" :key="index" class="timeline-item" :class="step.state">
          <div class="timeline-dot"><i :class="step.icon"></i></div>
          <div class="timeline-content">
            <div class="timeline-title">{{ step.title }}</div>
            <div class="timeline-desc">{{ step.desc }}</div>
            <div class="timeline-stamp">{{ step.time }}</div>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>

<script>
const SMALL_APARTMENT_IMAGES = [
  "house14.jpg",
  "house15.jpg",
  "house16.jpg",
  "house17.jpg",
  "house24.jpg",
  "house08.jpg"
];

const STATUS_MAP = {
  0: { label: "待审核", className: "status-pending" },
  1: { label: "申请通过", className: "status-approved" },
  2: { label: "申请驳回", className: "status-rejected" },
  3: { label: "押金已支付", className: "status-paid" },
  4: { label: "押金未支付", className: "status-rejected" },
  5: { label: "已结束", className: "status-ended" }
};

export default {
  name: "ApplyDetailPanel",
  props: {
    apply: {
      type: Object,
      default: function () {
        return {};
      }
    },
    user: {
      type: Object,
      default: function () {
        return {};
      }
    },
    // [P1-09] 审批请求在途时置 true，按钮 loading 且不可重复点击
    busy: {
      type: Boolean,
      default: false
    },
    picLocal: {
      type: String,
      default: ""
    },
    canApprove: {
      type: Boolean,
      default: false
    }
  },
  data() {
    return {
      currentIndex: 0,
      hovering: false
    };
  },
  computed: {
    house() {
      return this.apply && this.apply.houseResource ? this.apply.houseResource : {};
    },
    houseTitle() {
      return this.house.address || "房源详情";
    },
    fullAddress() {
      const region = [this.house.province, this.house.city, this.house.county]
        .filter(Boolean)
        .join("");
      const address = this.house.address || "";
      if (!region) {
        return address || "地址待补充";
      }
      if (address.indexOf(region) === 0) {
        return address;
      }
      return region + " " + address;
    },
    houseSubtitle() {
      const parts = [];
      parts.push(this.rentTypeLabel);
      if (this.house.houseType) {
        const type = String(this.house.houseType);
        parts.push(type.indexOf("室") >= 0 ? type : type + "室");
      }
      if (this.house.area) {
        parts.push(this.house.area + "㎡");
      }
      if (this.house.floor) {
        parts.push(this.house.floor + "层");
      }
      return parts.join(" · ");
    },
    rentTypeLabel() {
      // 种子数据 rentType 与 describe 前缀冲突时，以房源描述里的“整租/合租”为准
      const parts = String(this.house.describe || "")
        .split(/[｜|]/)
        .map(item => item.trim())
        .filter(Boolean);
      if (parts.length && /^(整租|合租|床位|公寓)$/.test(parts[0])) {
        return parts[0];
      }
      return Number(this.house.rentType) === 1 ? "合租" : "整租";
    },
    houseDescribe() {
      const text = this.house.describe || "";
      if (!text) {
        return "暂无房源描述。";
      }
      // 种子数据把标签也写进了描述（整租｜小区｜采光好…），这里重组成一句完整正文
      const parts = text
        .split(/[｜|]/)
        .map(item => item.trim())
        .filter(Boolean);
      if (parts.length >= 3) {
        const rentType = parts[0];
        const community = parts[1];
        const typeText = String(this.house.houseType || "");
        const houseType = typeText
          ? /室|厅|卫/.test(typeText)
            ? typeText
            : typeText + "室"
          : "";
        let text = "本房源位于" + community + "，" + rentType;
        if (this.house.area) {
          text += "，建筑面积" + this.house.area + "㎡";
        }
        if (houseType) {
          text += "，" + houseType + "户型";
        }
        if (this.house.floor) {
          text += "，所在楼层" + this.house.floor + "层";
        }
        return text + "。房屋具体状况以实地看房为准。";
      }
      return text;
    },
    tags() {
      const list = [];
      const tagList = this.house.tagList || [];
      tagList.forEach(tag => {
        const name = tag && (tag.name || tag.tagName);
        if (name) {
          list.push(String(name));
        }
      });
      const text = this.house.describe || "";
      const parts = text
        .split(/[｜|]/)
        .map(item => item.trim())
        .filter(Boolean);
      if (parts.length >= 2) {
        // 第一段是出租方式，第二段是小区名，从第三段开始才是真正的标签
        list.push(parts[0]);
        parts.slice(2).forEach(part => {
          String(part)
            .split(/[，,、]/)
            .forEach(item => {
              const value = item.trim();
              if (value) {
                list.push(value);
              }
            });
        });
      }
      const result = [];
      list.forEach(item => {
        if (result.indexOf(item) < 0 && result.length < 6) {
          result.push(item);
        }
      });
      return result;
    },
    images() {
      const area = Number(this.house.area);
      const pics = (this.house.picList || []).filter(pic => pic && pic.url);
      // 只要房源有真实上传图，就优先用真实图；house01 是种子数据里的别墅占位图，不能代表小户型
      const hasRealUpload = pics.some(
        pic => String(pic.url).indexOf("/default/house/house01.jpg") < 0
      );
      if (hasRealUpload) {
        return pics;
      }
      if (area > 0 && area <= 60) {
        return SMALL_APARTMENT_IMAGES.map((name, index) => ({
          id: "small-" + index,
          url: "/default/house/" + name
        }));
      }
      if (pics.length) {
        return pics;
      }
      return [{ id: "fallback", url: "/default/house/house04.jpg" }];
    },
    activeImage() {
      const pic = this.images[this.currentIndex] || this.images[0];
      return pic ? this.imageUrl(pic) : "";
    },
    priceText() {
      const money = Number(this.house.money);
      if (!isFinite(money) || money <= 0) {
        return "面议";
      }
      return money % 1 === 0 ? String(money) : money.toFixed(2);
    },
    depositText() {
      const deposit = Number(this.apply && this.apply.deposit);
      if (isFinite(deposit) && deposit > 0) {
        return "押金 ¥" + (deposit % 1 === 0 ? deposit : deposit.toFixed(2));
      }
      return "押一付三";
    },
    applyId() {
      return (this.apply && this.apply.id) || "-";
    },
    submitTime() {
      return this.formatDate(this.apply && this.apply.createDate);
    },
    auditTime() {
      return this.formatDate(this.apply && this.apply.updateDate);
    },
    rentPeriod() {
      const start = this.formatDate(this.apply && this.apply.startTime);
      const end = this.formatDate(this.apply && this.apply.endTime);
      if (start === "-" && end === "-") {
        return "待确认";
      }
      return start + " 至 " + end;
    },
    status() {
      return Number(this.apply && this.apply.state);
    },
    statusInfo() {
      return STATUS_MAP[this.status] || STATUS_MAP[0];
    },
    statusLabel() {
      return this.statusInfo.label;
    },
    statusClass() {
      return this.statusInfo.className;
    },
    isPending() {
      return this.status === 0;
    },
    actionNote() {
      if (this.status === 0) {
        return "当前账号无权审批，请联系房东或管理员处理。";
      }
      return "该申请已处理，审批动作已关闭。";
    },
    applicantName() {
      if (this.user && this.user.name) {
        return this.user.name;
      }
      if (this.apply && this.apply.createBy && this.apply.createBy.name) {
        return this.apply.createBy.name;
      }
      return "租客";
    },
    applicantInitial() {
      const name = this.applicantName || "租";
      return name.slice(0, 1);
    },
    applicantMeta() {
      const sex =
        this.user && (Number(this.user.sex) === 0 || Number(this.user.sex) === 1)
          ? Number(this.user.sex) === 0
            ? "男"
            : "女"
          : "";
      const birthday = this.formatDate(this.user && this.user.birthday);
      const parts = [];
      if (sex) {
        parts.push(sex);
      }
      if (birthday !== "-") {
        parts.push(birthday.slice(0, 10));
      }
      return parts.join(" · ") || "租客信息待补充";
    },
    applicantMobile() {
      return (this.user && this.user.mobile) || "";
    },
    applicantEmail() {
      return (this.user && this.user.email) || "";
    },
    infoItems() {
      const rawType = this.house.houseTypeStr || this.house.houseType || "";
      const typeText = String(rawType);
      const houseType = typeText
        ? /室|厅|卫/.test(typeText)
          ? typeText
          : typeText + "室"
        : "待补充";
      return [
        {
          label: "面积",
          value: this.house.area ? this.house.area + "㎡" : "待补充",
          icon: "el-icon-full-screen"
        },
        {
          label: "户型",
          value: houseType,
          icon: "el-icon-office-building"
        },
        {
          label: "楼层",
          value: this.house.floor ? this.house.floor + "层" : "待补充",
          icon: "el-icon-s-home"
        },
        {
          label: "修建时间",
          value: this.house.buildTime ? this.house.buildTime + "年" : "待补充",
          icon: "el-icon-date"
        },
        {
          label: "出租方式",
          value: this.rentTypeLabel,
          icon: "el-icon-key"
        },
        {
          label: "房源编号",
          value: this.house.id || "待补充",
          icon: "el-icon-postcard"
        }
      ];
    },
    timeline() {
      const submitted = {
        title: "提交申请",
        desc: "租客提交租房申请，进入房东审核队列。",
        time: this.submitTime,
        icon: "el-icon-edit-outline",
        state: "done"
      };
      const audit = {
        title: "房东审核",
        desc: this.isPending ? "等待房东或管理员处理。" : "审核已处理。",
        time: this.isPending ? "—" : this.auditTime,
        icon: this.isPending ? "el-icon-time" : "el-icon-s-check",
        state: this.isPending ? "current" : "done"
      };
      let result;
      if (this.status === 1) {
        result = { title: "申请通过", desc: "已通过审核，等待租客支付押金。", icon: "el-icon-circle-check", state: "done" };
      } else if (this.status === 2) {
        // [UI-08] 驳回原因来自 rejectReason（跨线契约），历史数据为 null 不报错
        const reason = this.apply && this.apply.rejectReason;
        result = { title: "申请驳回", desc: reason ? "拒绝原因：" + reason : "申请未通过，流程结束。", icon: "el-icon-circle-close", state: "rejected" };
      } else if (this.status === 3) {
        result = { title: "押金已支付", desc: "押金已到账，可进入合同签署。", icon: "el-icon-bank-card", state: "done" };
      } else if (this.status === 4) {
        result = { title: "押金未支付", desc: "申请通过但押金未支付，流程结束。", icon: "el-icon-warning-outline", state: "rejected" };
      } else if (this.status === 5) {
        result = { title: "流程结束", desc: "该申请已完成或已关闭。", icon: "el-icon-finished", state: "done" };
      } else {
        result = { title: "等待结果", desc: "审核完成后将在这里显示结果。", icon: "el-icon-time", state: "pending" };
      }
      result.time = this.isPending ? "—" : this.auditTime;
      return [submitted, audit, result];
    }
  },
  watch: {
    apply() {
      this.currentIndex = 0;
    }
  },
  methods: {
    imageUrl(pic) {
      const url = (pic && pic.url) || "";
      if (/^https?:\/\//.test(url) || url.indexOf("data:") === 0) {
        return url;
      }
      return this.picLocal + url;
    },
    prevImage() {
      if (!this.images.length) {
        return;
      }
      this.currentIndex = (this.currentIndex - 1 + this.images.length) % this.images.length;
    },
    nextImage() {
      if (!this.images.length) {
        return;
      }
      this.currentIndex = (this.currentIndex + 1) % this.images.length;
    },
    formatDate(value) {
      if (!value) {
        return "-";
      }
      const text = String(value);
      // 后端可能返回 yyyy-MM-dd HH:mm:ss 或时间戳；统一截到分钟，表格里等宽对齐
      if (/^\d{4}-\d{2}-\d{2}/.test(text)) {
        return text.slice(0, 16).replace("T", " ");
      }
      const date = new Date(value);
      if (isNaN(date.getTime())) {
        return text;
      }
      const pad = function (n) {
        return n < 10 ? "0" + n : String(n);
      };
      return (
        date.getFullYear() +
        "-" +
        pad(date.getMonth() + 1) +
        "-" +
        pad(date.getDate()) +
        " " +
        pad(date.getHours()) +
        ":" +
        pad(date.getMinutes())
      );
    }
  }
};
</script>

<style scoped>
.apply-detail-page {
  --ink-strong: var(--state-ink-strong);
  --ink-body: var(--state-neutral-text);
  --ink-muted: var(--text-muted);
  --line-soft: var(--state-line-soft);
  /* [docs65-2.0.0] 与列表页同边距：撑满 .el-main（左右 24px 由外壳给），底部只留节奏间距 */
  width: 100%;
  box-sizing: border-box;
  padding: 0 0 var(--space-6);
  color: var(--ink-strong);
  text-align: left;
}

.detail-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 36px;
  margin-bottom: 16px;
}
.breadcrumb {
  font-size: var(--font-table);
  color: var(--ink-muted);
}
.breadcrumb .sep {
  margin: 0 8px;
  color: var(--state-muted-ink);
}
.breadcrumb .current {
  color: var(--ink-body);
}
.topbar-actions {
  display: flex;
  align-items: center;
  gap: 12px;
}
.back-link {
  font-size: var(--font-table);
  color: var(--ink-body);
}

.detail-grid {
  display: grid;
  /* [docs65-2.0.0] 左列由固定 760px 改为自适应，宽屏下右侧价格卡不再被甩出中线 */
  grid-template-columns: minmax(0, 1fr) 380px;
  gap: var(--space-6);
  align-items: start;
}
.main-column,
.side-column {
  min-width: 0;
}
.side-column {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
}

/* 卡片表面统一走全局 .surface（ui.css）；本页只保留各卡自身的 padding/定位 */
.gallery-card {
  padding: 0;
  overflow: hidden;
}
.gallery {
  width: 100%;
}
.hero {
  position: relative;
  width: 100%;
  padding-top: 56.25%;
  background: var(--state-line-soft);
  overflow: hidden;
}
.hero-img {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.photo-count {
  position: absolute;
  top: 16px;
  right: 16px;
  z-index: 2;
  padding: 6px 12px;
  border-radius: var(--radius-pill);
  background: var(--overlay-dark);
  color: var(--bg-card);
  font-size: var(--font-table);
  line-height: 1;
  font-variant-numeric: tabular-nums;
  backdrop-filter: blur(8px);
}
.hero-nav {
  position: absolute;
  top: 50%;
  z-index: 2;
  width: 40px;
  height: 40px;
  margin-top: -20px;
  border: 0;
  border-radius: 50%;
  background: var(--overlay-dark);
  color: var(--bg-card);
  font-size: var(--font-h2);
  cursor: pointer;
  opacity: 0;
  transform: translateY(4px);
  transition: opacity 0.18s ease, transform 0.18s ease, background 0.18s ease;
}
.hero-nav.visible,
.hero-nav:focus {
  opacity: 1;
  transform: translateY(0);
}
.hero-nav:hover {
  background: var(--overlay-dark-strong);
}
.hero-nav.prev {
  left: 16px;
}
.hero-nav.next {
  right: 16px;
}

.thumbs {
  display: flex;
  gap: 8px;
  padding: 12px 16px 16px;
  overflow-x: auto;
  background: var(--bg-card);
}
.thumb {
  flex: 0 0 92px;
  width: 92px;
  height: 58px;
  padding: 0;
  border: 2px solid transparent;
  border-radius: var(--radius-btn);
  overflow: hidden;
  background: var(--state-line-soft);
  cursor: pointer;
  opacity: 0.72;
  transition: opacity 0.18s ease, border-color 0.18s ease;
}
.thumb img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.thumb:hover {
  opacity: 1;
}
.thumb.active {
  border-color: var(--brand-primary);
  opacity: 1;
}

.house-head {
  padding: 24px;
}
.house-title {
  margin: 0;
  font-size: var(--font-display);
  line-height: 1.35;
  font-weight: 700;
  letter-spacing: -0.01em;
  color: var(--ink-strong);
}
.house-subtitle {
  margin-top: 8px;
  font-size: var(--font-sm);
  line-height: 1.6;
  color: var(--ink-body);
}
.house-address {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 6px;
  font-size: var(--font-table);
  color: var(--ink-muted);
}
.tag-list {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 16px;
}
.tag-pill {
  display: inline-flex;
  align-items: center;
  height: 28px;
  padding: 0 12px;
  border-radius: var(--radius-pill);
  background: var(--state-surface-muted);
  color: var(--state-body-ink);
  font-size: var(--font-table);
  line-height: 1;
}
.muted-pill {
  color: var(--ink-muted);
}

.section-card {
  padding: 24px;
  margin-top: 24px;
}
/* [docs65-2.0.0] 原名 .section-head 与 ui.css 全局分组标题同名（全局带 margin-top:24px），改名隔离 */
.detail-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--space-3);
}
.section-title {
  margin: 0;
  font-size: var(--font-h2);
  line-height: 1.45;
  font-weight: 600;
  color: var(--ink-strong);
}
.section-text {
  margin: 0;
  font-size: var(--font-sm);
  line-height: 1.7;
  color: var(--ink-body);
  white-space: pre-wrap;
}

.info-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 20px 24px;
  margin-top: 4px;
}
.info-item {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  min-width: 0;
}
/* [docs65-2.0.0] 底色/圆角交给 .surface--inset（--bg-subtle + --radius-btn），这里只管尺寸与字色 */
.info-icon {
  flex: 0 0 34px;
  width: 34px;
  height: 34px;
  color: var(--state-neutral-text);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: var(--font-body);
}
.info-label {
  font-size: var(--font-table);
  line-height: 1.4;
  color: var(--ink-muted);
}
.info-value {
  margin-top: 3px;
  font-size: var(--font-sm);
  line-height: 1.45;
  color: var(--ink-strong);
  font-weight: 500;
  word-break: break-all;
}

.map-panel {
  position: relative;
  height: 180px;
  margin-top: 4px;
  border-radius: var(--radius-card);
  overflow: hidden;
  background: var(--state-surface-soft);
}
.map-grid {
  position: absolute;
  inset: 0;
  background-image: linear-gradient(var(--bg-card) 1px, transparent 1px),
    linear-gradient(90deg, var(--bg-card) 1px, transparent 1px);
  background-size: 36px 36px;
  transform: rotate(-8deg) scale(1.2);
}
.map-road {
  position: absolute;
  background: var(--state-line-strong);
  border-radius: var(--radius-pill);
}
.road-a {
  left: -10%;
  right: -10%;
  top: 62%;
  height: 12px;
  transform: rotate(-8deg);
}
.road-b {
  top: -10%;
  bottom: -10%;
  left: 38%;
  width: 9px;
  transform: rotate(18deg);
}
.map-pin {
  position: absolute;
  left: 50%;
  top: 44%;
  transform: translate(-50%, -50%);
  width: 38px;
  height: 38px;
  border-radius: 50% 50% 50% 4px;
  background: var(--brand-primary);
  color: var(--bg-card);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: var(--font-h2);
  transform: translate(-50%, -50%) rotate(-45deg);
  box-shadow: 0 6px 16px var(--shadow-focusRing);
}
.map-pin i {
  transform: rotate(45deg);
}
.map-badge {
  position: absolute;
  top: 12px;
  left: 12px;
  padding: 5px 10px;
  border-radius: var(--radius-pill);
  background: var(--bg-card);
  color: var(--ink-muted);
  font-size: var(--font-caption);
  line-height: 1;
}
.map-label {
  position: absolute;
  left: 16px;
  bottom: 14px;
  display: flex;
  align-items: center;
  gap: 6px;
  max-width: calc(100% - 32px);
  padding: 8px 12px;
  border-radius: var(--radius-card);
  background: var(--bg-card);
  color: var(--ink-body);
  font-size: var(--font-table);
  box-shadow: var(--shadow-card);
}
.nearby-note {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 12px;
  font-size: var(--font-table);
  color: var(--ink-muted);
}

.price-card {
  padding: 24px;
  position: sticky;
  top: 16px;
}
.price-kicker {
  font-size: var(--font-table);
  color: var(--ink-muted);
}
.price-line {
  display: flex;
  align-items: baseline;
  gap: 2px;
  margin-top: 4px;
}
.currency {
  font-size: var(--font-xl);
  font-weight: 600;
  color: var(--ink-strong);
}
.price {
  font-size: var(--font-kpi);
  line-height: 1.1;
  font-weight: 700;
  letter-spacing: -0.03em;
  color: var(--ink-strong);
  font-variant-numeric: tabular-nums;
}
.price-unit {
  margin-left: 6px;
  font-size: var(--font-sm);
  color: var(--ink-muted);
}
.deposit-line {
  margin-top: 6px;
  font-size: var(--font-table);
  color: var(--ink-body);
}
.price-divider {
  height: 1px;
  margin: 20px 0;
  background: var(--line-soft);
}
.action-stack {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.action-primary,
.action-secondary {
  width: 100%;
  height: 42px;
  /* [docs65-2.0.0] 按钮圆角随 token（radius-btn 8px），与全站按钮一致；12px 只给卡片 */
  border-radius: var(--radius-btn);
  font-size: var(--font-sm);
}
.action-primary {
  background: var(--brand-primary);
  border-color: var(--brand-primary);
}
.action-primary:hover {
  background: var(--brand-primary-hover);
  border-color: var(--brand-primary-hover);
}
.action-secondary {
  color: var(--ink-body);
  border-color: var(--state-divider);
  background: var(--bg-card);
}
/* 底色/圆角交给 .surface--inset */
.action-note {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  padding: var(--space-3);
  color: var(--ink-body);
  font-size: var(--font-table);
  line-height: 1.6;
}

.summary-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.summary-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  font-size: var(--font-table);
  line-height: 1.6;
}
.summary-label {
  flex: 0 0 64px;
  color: var(--ink-muted);
}
.summary-value {
  flex: 1;
  text-align: right;
  color: var(--ink-strong);
}
.mono {
  flex: 1;
  text-align: right;
  font-family: "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace;
  font-size: var(--font-caption);
  color: var(--ink-body);
  word-break: break-all;
}

.applicant-card {
  padding: 24px;
}
.applicant {
  display: flex;
  align-items: center;
  gap: 14px;
}
.avatar {
  flex: 0 0 48px;
  width: 48px;
  height: 48px;
  border-radius: 50%;
  background: var(--state-brand-bg);
  color: var(--brand-primary);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: var(--font-xl);
  font-weight: 600;
}
.avatar.small {
  flex-basis: 36px;
  width: 36px;
  height: 36px;
  font-size: var(--font-body);
}
.applicant-name {
  font-size: var(--font-sm);
  font-weight: 600;
  color: var(--ink-strong);
}
.applicant-meta {
  margin-top: 4px;
  font-size: var(--font-table);
  color: var(--ink-muted);
}
.contact-list {
  margin-top: 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.contact-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--font-table);
  color: var(--ink-body);
}

.timeline-card {
  margin-top: 24px;
  padding: 24px;
}
.timeline-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 24px;
  padding-bottom: 20px;
  border-bottom: 1px solid var(--line-soft);
}
.timeline-sub {
  margin-top: 4px;
  font-size: var(--font-table);
  color: var(--ink-muted);
}
.timeline-applicant {
  display: flex;
  align-items: center;
  gap: 10px;
}
.timeline-name {
  font-size: var(--font-table);
  font-weight: 500;
  color: var(--ink-strong);
}
.timeline-time {
  font-size: var(--font-table);
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}
.timeline {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0;
  padding-top: 24px;
}
.timeline-item {
  position: relative;
  display: flex;
  gap: 12px;
  padding-right: 24px;
}
.timeline-item::before {
  content: "";
  position: absolute;
  left: 17px;
  top: 34px;
  width: calc(100% - 34px);
  height: 1px;
  background: var(--state-disabled-bg);
}
.timeline-item:last-child::before {
  display: none;
}
.timeline-dot {
  position: relative;
  z-index: 1;
  flex: 0 0 34px;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: var(--state-surface-muted);
  color: var(--ink-muted);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: var(--font-sm);
}
.timeline-item.done .timeline-dot {
  background: var(--state-brand-bg);
  color: var(--brand-primary);
}
.timeline-item.current .timeline-dot {
  background: var(--state-warning-bg);
  color: var(--state-warning-text);
}
.timeline-item.rejected .timeline-dot {
  background: var(--state-danger-bg);
  color: var(--state-danger-text);
}
.timeline-title {
  font-size: var(--font-sm);
  font-weight: 600;
  color: var(--ink-strong);
}
.timeline-desc {
  margin-top: 4px;
  font-size: var(--font-table);
  line-height: 1.6;
  color: var(--ink-body);
}
.timeline-stamp {
  margin-top: 6px;
  font-size: var(--font-caption);
  color: var(--ink-muted);
  font-family: "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace;
}

.status-badge {
  display: inline-flex;
  align-items: center;
  height: 26px;
  padding: 0 10px;
  border-radius: var(--radius-pill);
  font-size: var(--font-caption);
  font-weight: 500;
  white-space: nowrap;
}
.status-pending {
  background: var(--state-warning-bg);
  color: var(--state-warning-text);
  border: 1px solid var(--state-warning-border);
}
.status-approved {
  background: var(--state-success-bg);
  color: var(--state-success-text);
  border: 1px solid var(--state-success-border);
}
.status-rejected {
  background: var(--state-danger-bg);
  color: var(--state-danger-text);
  border: 1px solid var(--state-danger-border);
}
.status-paid {
  background: var(--state-info-bg);
  color: var(--state-info-text);
  border: 1px solid var(--state-info-border);
}
.status-ended {
  background: var(--state-neutral-bg);
  color: var(--state-neutral-text);
  border: 1px solid var(--border-base);
}

@media (max-width: 1240px) {
  .detail-grid {
    grid-template-columns: minmax(0, 1fr) 340px;
    gap: var(--space-5);
  }
}
</style>
