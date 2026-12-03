<template>
  <div class="showData">
    <el-row>
      <div class="houseBaseTitle">房源基本信息</div>
    </el-row>
    <el-row class="houseBase">
      <el-col :span="8">
        <div id="houseAddress" class="chart"></div>
      </el-col>
      <el-col :span="8">
        <div id="housePrice" class="chart"></div>
      </el-col>
      <el-col :span="8">
        <div id="houseSize" class="chart"></div>
      </el-col>
    </el-row>
    <el-row>
      <div class="houseBaseTitle">交易基本信息</div>
    </el-row>
    <el-row class="tradeInfo">
      <el-col :span="8">
        <div id="tradeTimeColumn" class="chart"></div>
      </el-col>
      <el-col :span="8">
        <div id="tradeTimeLine" class="chart"></div>
      </el-col>
      <el-col :span="8">
        <div id="tradeTime" class="chart"></div>
      </el-col>
    </el-row>
    <el-empty v-if="!loading && empty" description="暂无统计数据"></el-empty>
  </div>
</template>

<script>
import * as echarts from "echarts";

/**
 * 数据展示页。
 *
 * 后端 `sysCommon/getDataCount` 返回：
 *   addResultList[{name,value}]、priceResultList[{name,value}]、areaResultList[{name,value}]、
 *   houseRentMonthList[yyyy-MM]、houseRentMonthCountList[int]
 * 房东角色（role=1）后端只统计自己的房源。
 */
export default {
  name: "ShowData",
  data() {
    return {
      loading: false,
      empty: false,
      charts: {},
      dataCount: {
        areaResultList: [],
        priceResultList: [],
        addResultList: [],
        houseRentMonthList: [],
        houseRentMonthCountList: []
      }
    };
  },
  methods: {
    getDataCount() {
      this.loading = true;
      this.$network
        .getDataCount()
        .then(res => {
          const body = (res && res.data) || {};
          if (body.code != "200" || !body.data) {
            this.empty = true;
            this.$message.error(body.message || "统计数据获取失败");
            return;
          }
          const data = body.data || {};
          // 后端某些统计项在无数据时不给键，这里统一兜底成空数组，避免 echarts 报错
          this.dataCount = {
            areaResultList: data.areaResultList || [],
            priceResultList: data.priceResultList || [],
            addResultList: data.addResultList || [],
            houseRentMonthList: data.houseRentMonthList || [],
            houseRentMonthCountList: data.houseRentMonthCountList || []
          };
          this.empty =
            this.dataCount.addResultList.length === 0 &&
            this.dataCount.priceResultList.length === 0 &&
            this.dataCount.areaResultList.length === 0;
          if (this.empty) {
            return;
          }
          this.$nextTick(() => {
            this.renderCharts();
          });
        })
        .catch(err => {
          console.log(err);
          this.empty = true;
        })
        .then(() => {
          this.loading = false;
        });
    },
    /**统一 init/setOption，实例缓存到 this.charts，便于 resize 与销毁 */
    render(id, option) {
      const dom = document.getElementById(id);
      if (!dom) {
        return;
      }
      if (!this.charts[id]) {
        this.charts[id] = echarts.init(dom);
      }
      this.charts[id].setOption(option, true);
    },
    renderCharts() {
      this.render("houseAddress", this.pieOption("房源地址占比", this.dataCount.addResultList));
      this.render(
        "housePrice",
        this.pieOption("房源价格占比(元/月/人)", this.dataCount.priceResultList, ["30%", "60%"])
      );
      this.render("houseSize", this.pieOption("房源面积占比", this.dataCount.areaResultList));
      this.render("tradeTimeColumn", this.barOption("交易量柱状图(最近一年)"));
      this.render("tradeTimeLine", this.lineOption("交易量折线图(最近一年)"));
    },
    pieOption(title, data, radius) {
      return {
        title: { text: title },
        tooltip: { trigger: "item", formatter: "{a} <br/>{b}: {c} ({d}%)" },
        series: [
          {
            name: title,
            type: "pie",
            radius: radius || "50%",
            data: data || [],
            itemStyle: {
              emphasis: {
                shadowBlur: 10,
                shadowOffsetX: 0,
                shadowColor: "rgba(0, 0, 0, 0.2)"
              },
              normal: {
                label: { show: true, formatter: "{b}" },
                labelLine: { show: true, length: 30 }
              }
            }
          }
        ]
      };
    },
    barOption(title) {
      return {
        title: { text: title },
        tooltip: {},
        xAxis: { data: this.dataCount.houseRentMonthList },
        yAxis: {},
        series: [{ name: "交易量", type: "bar", data: this.dataCount.houseRentMonthCountList }]
      };
    },
    lineOption(title) {
      return {
        title: { text: title },
        xAxis: { data: this.dataCount.houseRentMonthList },
        yAxis: {},
        series: [{ name: "交易量", type: "line", data: this.dataCount.houseRentMonthCountList }]
      };
    },
    resizeCharts() {
      Object.keys(this.charts).forEach(id => {
        if (this.charts[id]) {
          this.charts[id].resize();
        }
      });
    }
  },
  mounted() {
    this.getDataCount();
    // 窗口尺寸变化时重算，否则图表在缩放后会错位/留白
    window.addEventListener("resize", this.resizeCharts);
  },
  beforeDestroy() {
    window.removeEventListener("resize", this.resizeCharts);
    Object.keys(this.charts).forEach(id => {
      if (this.charts[id]) {
        this.charts[id].dispose();
      }
    });
    this.charts = {};
  }
};
</script>

<style scoped>
.showData {
  font-family: 华文楷体;
  font-size: 26px;
  font-weight: bold;
  height: 830px;
  overflow: scroll;
  overflow-x: hidden !important;
}
.houseBaseTitle {
  background: #e5e9f2;
  height: 40px;
  line-height: 40px;
}
.chart {
  width: 480px;
  max-width: 100%;
  height: 360px;
}
.houseBase,
.tradeInfo {
  height: 400px;
}
</style>
