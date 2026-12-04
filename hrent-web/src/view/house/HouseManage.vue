<template>
  <div class="houseManage">
    <div class="page-top">
      <div>
        <div class="page-title">房源管理</div>
        <div class="page-sub">发布、审核并维护房源信息</div>
      </div>
      <el-button type="primary" icon="el-icon-plus" @click="addHouse">发布房源</el-button>
    </div>

    <div class="filter-card">
      <el-form :inline="true" :model="searchHouse" class="searchHouse" size="small">
        <el-form-item label="状态">
          <el-select v-model="searchHouse.state" placeholder="全部状态" clearable>
            <el-option label="审核中" :value="0"></el-option>
            <el-option label="已发布" :value="1"></el-option>
            <el-option label="已出租" :value="2"></el-option>
          </el-select>
        </el-form-item>
        <el-form-item label="检索条件">
          <el-input v-model="searchHouse.condition" clearable placeholder="地址或房源编号"></el-input>
        </el-form-item>
        <el-button type="primary" size="small" icon="el-icon-search" @click="findHousePage">搜索</el-button>
        <el-button size="small" icon="el-icon-refresh" @click="resetSearch">重置</el-button>
      </el-form>
    </div>

    <div class="table-card">
      <el-table
        :data="houseList"
        :header-cell-style="{
          'background-color': '#F4F7FB',
          'height': '3.2vw',
          'padding': '0',
          'border': 'none',
          'font-size': '0.7vw',
          'color': '#667085',
          'font-weight': '600'
        }"
        height="600"
        :row-class-name="tableRowClassName"
        style="width: 100%; overflow: scroll; overflow-x: hidden !important;"
      >
        <el-table-column type="index" label="序号" width="60"></el-table-column>
        <el-table-column label="封面" width="84">
          <template v-slot="scope">
            <el-image
              v-if="scope.row.picList && scope.row.picList.length"
              :src="picUrl(scope.row.picList[0].url)"
              fit="cover"
              class="table-cover"
            ></el-image>
            <div v-else class="table-cover table-cover-empty">
              <i class="el-icon-picture-outline"></i>
            </div>
          </template>
        </el-table-column>
        <el-table-column prop="id" label="房源编号" width="180px" show-overflow-tooltip sortable></el-table-column>
        <el-table-column label="所在地区">
          <template v-slot="scope">
            {{ scope.row.province + scope.row.city + scope.row.county }}
          </template>
        </el-table-column>
        <el-table-column prop="address" label="详细地址" show-overflow-tooltip></el-table-column>
        <el-table-column prop="money" label="租金(元/月)" sortable></el-table-column>
        <el-table-column prop="area" label="面积(㎡)" sortable></el-table-column>
        <el-table-column prop="houseTypeStr" label="户型"></el-table-column>
        <el-table-column prop="floor" label="楼层" sortable></el-table-column>
        <el-table-column label="标签" width="170">
          <template v-slot="scope">
            <el-tag
              v-for="tag in (scope.row.tagList || [])"
              :key="tag.id"
              size="mini"
              :color="tag.rgb"
              style="margin: 2px 2px 0 0; color: #fff; border: none"
            >{{ tag.name }}</el-tag>
            <span v-if="!scope.row.tagList || !scope.row.tagList.length" class="tag-empty">无</span>
          </template>
        </el-table-column>
        <el-table-column label="出租类型">
          <template v-slot="scope">
            {{ scope.row.rentType == 0 ? "整租" : "合租" }}
          </template>
        </el-table-column>
        <el-table-column prop="state" label="状态" sortable>
          <template v-slot="scope">
            <el-tag v-if="scope.row.state == 0" type="warning">审核中</el-tag>
            <el-tag v-if="scope.row.state == 1" type="success">已发布</el-tag>
            <el-tag v-if="scope.row.state == 2" type="info">已出租</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="房东">
          <template v-slot="scope">
            {{ scope.row.createBy == null ? "" : scope.row.createBy.name }}
          </template>
        </el-table-column>
        <el-table-column prop="createDate" label="创建时间" sortable></el-table-column>
        <el-table-column label="操作" width="210px">
          <template v-slot="scope">
            <el-button size="mini" type="success" v-if="scope.row.state == 0" @click="adoptHouse(scope.row)">通过审核</el-button>
            <el-button size="mini" type="primary" icon="el-icon-edit" @click="edit(scope.row)"></el-button>
            <el-button size="mini" type="warning" icon="el-icon-delete" @click="deleteHouse(scope.row.id)"></el-button>
          </template>
        </el-table-column>
      </el-table>
      <el-pagination
        @size-change="sizeChange"
        @current-change="currentChange"
        background
        layout="total,sizes,prev, pager, next"
        :page-sizes="[10, 20, 30, 40]"
        :page-size="housePage.pageSize"
        :current-page="housePage.pageNo"
        :total="housePage.count"
      ></el-pagination>
    </div>

    <el-dialog
      :visible.sync="houseDialogVisible"
      :title="houseEdit.id ? '编辑房源' : '发布房源'"
      width="880px"
      custom-class="house-dialog"
      :close-on-click-modal="false"
      @closed="resetHouseDialog"
    >
      <div class="dialog-lead">
        <span class="lead-dot"></span>
        <span>{{ houseEdit.id ? '修改房源信息，保存后仍按原状态展示' : '填写房源信息，提交后进入审核队列' }}</span>
      </div>

      <el-form ref="houseEdit" :model="houseEdit" :rules="rules" label-position="top" size="medium" class="house-form">
        <div class="form-section">
          <div class="section-head">
            <span class="section-no">01</span>
            <div class="section-head-text">
              <h4>房源位置</h4>
              <p>省、市、区自动联动，也可以直接在地图上选点</p>
            </div>
          </div>

          <el-row :gutter="18">
            <el-col :span="8">
              <el-form-item label="省份" prop="province">
                <el-select
                  v-model="houseEdit.province"
                  filterable
                  clearable
                  placeholder="请选择省份"
                  class="full-width"
                  @change="handleProvinceChange"
                >
                  <el-option v-for="item in provinceOptions" :key="item.value" :label="item.label" :value="item.value"></el-option>
                </el-select>
              </el-form-item>
            </el-col>
            <el-col :span="8">
              <el-form-item label="城市" prop="city">
                <el-select
                  v-model="houseEdit.city"
                  filterable
                  clearable
                  placeholder="请选择城市"
                  class="full-width"
                  :disabled="!houseEdit.province"
                  @change="handleCityChange"
                >
                  <el-option v-for="item in cityOptions" :key="item.value" :label="item.label" :value="item.value"></el-option>
                </el-select>
              </el-form-item>
            </el-col>
            <el-col :span="8">
              <el-form-item label="区 / 县" prop="county">
                <el-select
                  v-model="houseEdit.county"
                  filterable
                  clearable
                  placeholder="请选择区 / 县"
                  class="full-width"
                  :disabled="!houseEdit.city"
                >
                  <el-option v-for="item in countyOptions" :key="item.value" :label="item.label" :value="item.value"></el-option>
                </el-select>
              </el-form-item>
            </el-col>
          </el-row>

          <el-form-item label="详细地址" prop="address">
            <el-input v-model="houseEdit.address" placeholder="请输入小区、楼栋、门牌号">
              <el-button slot="append" icon="el-icon-map-location" @click="openMapPicker">地图选点</el-button>
            </el-input>
          </el-form-item>

          <div v-if="hasLocation" class="location-picked">
            <div class="location-icon"><i class="el-icon-location"></i></div>
            <div class="location-copy">
              <strong>已选中房源位置</strong>
              <span>{{ locationText }}</span>
            </div>
            <el-button type="text" @click="openMapPicker">重新选点</el-button>
          </div>
        </div>

        <div class="form-section">
          <div class="section-head">
            <span class="section-no">02</span>
            <div class="section-head-text">
              <h4>租金与户型</h4>
              <p>价格、面积和户型会展示在小程序房源详情中</p>
            </div>
          </div>

          <el-row :gutter="18">
            <el-col :span="8">
              <el-form-item label="租金" prop="money">
                <el-input v-model="houseEdit.money" placeholder="请输入租金">
                  <template slot="append">元/月</template>
                </el-input>
              </el-form-item>
            </el-col>
            <el-col :span="8">
              <el-form-item label="面积" prop="area">
                <el-input v-model="houseEdit.area" placeholder="请输入面积">
                  <template slot="append">㎡</template>
                </el-input>
              </el-form-item>
            </el-col>
            <el-col :span="8">
              <el-form-item label="户型" prop="houseType">
                <el-select v-model="houseEdit.houseType" placeholder="请选择户型" class="full-width">
                  <el-option v-for="item in houseTypeList" :label="item.label" :value="item.value" :key="item.id"></el-option>
                </el-select>
              </el-form-item>
            </el-col>
          </el-row>

          <el-row :gutter="18">
            <el-col :span="8">
              <el-form-item label="楼层" prop="floor">
                <el-input v-model="houseEdit.floor" placeholder="例如：8">
                  <template slot="append">层</template>
                </el-input>
              </el-form-item>
            </el-col>
            <el-col :span="8">
              <el-form-item label="修建时间" prop="buildTime">
                <el-input v-model="houseEdit.buildTime" placeholder="例如：2015"></el-input>
              </el-form-item>
            </el-col>
            <el-col :span="8">
              <el-form-item label="出租类型" prop="rentType">
                <el-select v-model="houseEdit.rentType" placeholder="请选择出租类型" class="full-width">
                  <el-option label="整租" :value="0"></el-option>
                  <el-option label="合租" :value="1"></el-option>
                </el-select>
              </el-form-item>
            </el-col>
          </el-row>

          <el-row :gutter="18">
            <el-col :span="8">
              <el-form-item label="合租人数" prop="peopleNum">
                <el-input v-model="houseEdit.peopleNum" placeholder="整租时填 1">
                  <template slot="append">人</template>
                </el-input>
              </el-form-item>
            </el-col>
          </el-row>
        </div>

        <div class="form-section">
          <div class="section-head">
            <span class="section-no">03</span>
            <div class="section-head-text">
              <h4>房源图片</h4>
              <p>第一张图片会作为列表和小程序详情页的封面</p>
            </div>
          </div>

          <div class="pic-grid">
            <div v-for="(pic, index) in houseEdit.picList" :key="pic.id || pic.url" class="pic-card">
              <el-image :src="picUrl(pic.url)" fit="cover" class="pic-image"></el-image>
              <span v-if="index === 0" class="cover-flag">封面</span>
              <button type="button" class="pic-remove" title="移除图片" @click="removePic(index)">
                <i class="el-icon-close"></i>
              </button>
            </div>

            <el-upload
              v-if="houseEdit.picList.length < 6"
              class="pic-uploader"
              action="#"
              accept="image/*"
              :show-file-list="false"
              :before-upload="beforePicUpload"
              :http-request="uploadHousePic"
            >
              <div class="pic-add">
                <i class="el-icon-plus"></i>
                <span>添加图片</span>
                <small>{{ houseEdit.picList.length }} / 6</small>
              </div>
            </el-upload>
          </div>
          <p class="pic-tip"><i class="el-icon-info"></i> 支持 JPG、PNG，单张不超过 10MB；建议使用 4:3 横图。</p>
        </div>

        <div class="form-section form-section-last">
          <div class="section-head">
            <span class="section-no">04</span>
            <div class="section-head-text">
              <h4>房源描述</h4>
              <p>补充采光、交通、配套等亮点，帮助租客快速判断</p>
            </div>
          </div>
          <el-form-item label="房源标签">
            <el-select
              v-model="houseEdit.tagIds"
              multiple
              filterable
              placeholder="选择标签（AI 推荐按标签名匹配“养宠/近地铁”等偏好）"
              class="full-width"
            >
              <el-option v-for="tag in tagOptions" :key="tag.id" :label="tag.name" :value="tag.id"></el-option>
            </el-select>
            <p class="pic-tip">
              <i class="el-icon-info"></i>
              标签来自后端标签库；后端仅在标签非空时覆盖，清空后保存不会解绑已有标签
            </p>
          </el-form-item>
          <el-form-item label="房源描述" prop="describe">
            <el-input
              type="textarea"
              :rows="3"
              maxlength="300"
              show-word-limit
              v-model="houseEdit.describe"
              placeholder="例如：南向两居室，近地铁 3 号线，家电齐全，可随时看房"
            ></el-input>
          </el-form-item>
        </div>
      </el-form>

      <div slot="footer" class="dialog-footer house-dialog-footer">
        <div class="footer-hint"><i class="el-icon-shield-check"></i> 发布后进入审核，审核通过才会对外展示</div>
        <div>
          <el-button size="small" @click="cancelEdit">取 消</el-button>
          <el-button size="small" type="primary" :loading="saving" @click="saveHouseForm('houseEdit')">保 存</el-button>
        </div>
      </div>
    </el-dialog>

    <el-dialog
      :visible.sync="mapDialogVisible"
      title="选择房源位置"
      width="820px"
      append-to-body
      custom-class="map-dialog"
      @opened="initMap"
      @closed="destroyMap"
    >
      <div class="map-toolbar">
        <div class="map-tip"><i class="el-icon-pointer"></i> 点击地图任意位置，自动解析地址并回填省市区</div>
        <el-button size="small" icon="el-icon-my-location" :loading="mapResolving" @click="locateCurrent">定位我附近</el-button>
      </div>
      <div id="house-map" class="house-map" v-loading="mapLoading" element-loading-text="地图加载中..."></div>
      <div v-if="mapPick.latitude" class="map-result">
        <div class="map-result-icon"><i class="el-icon-location"></i></div>
        <div class="map-result-main">
          <strong>{{ mapResolving ? '正在解析地址...' : (mapPick.address || '已选中该位置') }}</strong>
          <span>{{ mapPick.longitude }}, {{ mapPick.latitude }}</span>
        </div>
      </div>
      <div v-else class="map-empty-tip">还没有选择位置，请在地图上点击一个点。</div>
      <div slot="footer" class="dialog-footer">
        <el-button size="small" @click="mapDialogVisible = false">取 消</el-button>
        <el-button size="small" type="primary" :disabled="!mapPick.latitude" @click="confirmMapPick">使用这个位置</el-button>
      </div>
    </el-dialog>
  </div>
</template>

<script>
import axios from "axios";
import chinaArea from "../../assets/china-area.json";
import { base } from "../../config";
import { applyLocalPage } from "../../utils/page";

function emptyHouse() {
  return {
    id: "",
    province: "",
    city: "",
    county: "",
    address: "",
    money: "",
    area: "",
    houseType: "",
    floor: "",
    buildTime: "",
    rentType: 0,
    peopleNum: 1,
    describe: "",
    latitude: null,
    longitude: null,
    picList: [],
    tagIds: []
  };
}

function emptyMapPick() {
  return {
    latitude: null,
    longitude: null,
    address: "",
    province: "",
    city: "",
    county: ""
  };
}

function simplifyAreaName(name) {
  return String(name || "")
    .replace(/(省|市|自治区|特别行政区|自治州|地区|盟)$/g, "")
    .trim();
}

function sameAreaName(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const na = simplifyAreaName(a);
  const nb = simplifyAreaName(b);
  return na === nb || (na.length >= 2 && nb.length >= 2 && (na.indexOf(nb) === 0 || nb.indexOf(na) === 0));
}

function findAreaOption(options, name) {
  if (!name || !options || !options.length) return null;
  for (let i = 0; i < options.length; i++) {
    if (sameAreaName(options[i].value, name) || sameAreaName(options[i].label, name)) {
      return options[i];
    }
  }
  return null;
}

export default {
  name: "HouseManage",
  data() {
    return {
      searchHouse: {
        state: null,
        condition: ""
      },
      housePage: {
        count: 0,
        pageSize: 10,
        pageNo: 1
      },
      houseList: [],
      //后端 findPage 不分页且 count 恒 0（见 utils/page.js），这里保留全量做本地分页
      allRows: [],
      houseTypeList: [],
      tagOptions: [],
      provinceOptions: chinaArea,
      cityOptions: [],
      countyOptions: [],
      houseDialogVisible: false,
      saving: false,
      houseEdit: emptyHouse(),
      rules: {
        province: [{ required: true, message: "请选择省份", trigger: "change" }],
        city: [{ required: true, message: "请选择城市", trigger: "change" }],
        county: [{ required: true, message: "请选择区 / 县", trigger: "change" }],
        address: [{ required: true, message: "请输入详细地址", trigger: "blur" }],
        money: [{ required: true, message: "请输入租金", trigger: "blur" }],
        area: [{ required: true, message: "请输入面积", trigger: "blur" }],
        houseType: [{ required: true, message: "请选择户型", trigger: "change" }]
      },
      mapDialogVisible: false,
      mapLoading: false,
      mapResolving: false,
      mapScriptPromise: null,
      mapInstance: null,
      mapMarker: null,
      mapPick: emptyMapPick()
    };
  },
  computed: {
    hasLocation() {
      return !!(this.houseEdit.latitude && this.houseEdit.longitude);
    },
    /**
     * 关键字过滤放在前端：后端 HouseResourceDao 的 condition 只匹配 a.create_by（房东 id），
     * 用地址/房源编号去搜永远为空。后端 findPage 本来就返回全量，本地过滤等价且符合输入框语义。
     */
    filteredRows() {
      const kw = String(this.searchHouse.condition || "").trim().toLowerCase();
      if (!kw) {
        return this.allRows;
      }
      return this.allRows.filter(row =>
        [row.id, row.address, row.province, row.city, row.county]
          .some(value => String(value || "").toLowerCase().indexOf(kw) >= 0)
      );
    },
    locationText() {
      if (!this.hasLocation) return "";
      const region = [this.houseEdit.province, this.houseEdit.city, this.houseEdit.county]
        .filter(Boolean)
        .join(" ");
      return region || `${this.houseEdit.longitude}, ${this.houseEdit.latitude}`;
    }
  },
  methods: {
    sizeChange(val) {
      this.housePage.pageSize = val;
      this.housePage.pageNo = 1;
      this.applyPage();
    },
    currentChange(val) {
      this.housePage.pageNo = val;
      this.applyPage();
    },
    /**按「前端过滤后的全量」切当前页（后端不分页，见 utils/page.js） */
    applyPage() {
      applyLocalPage(this, { all: this.filteredRows, page: this.housePage, listKey: "houseList" });
    },
    tableRowClassName({ rowIndex }) {
      return rowIndex % 2 === 0 ? "warning-row" : "warning-col";
    },
    resetSearch() {
      this.searchHouse = { state: null, condition: "" };
      this.housePage.pageNo = 1;
      this.findHousePage();
    },
    findHousePage() {
      // 关键字不发给后端（后端 condition 语义是房东 id，见 filteredRows 注释），这里只带状态
      let params = {
        pageNo: 1,
        pageSize: this.housePage.pageSize
      };
      if (this.searchHouse.state != null) {
        params["state"] = this.searchHouse.state;
      }
      this.$network
        .findHousePageJson(params)
        .then(res => {
          if (res.data.code == "200") {
            //后端返回的是全量 list 且 count 恒 0，这里落地全量后按关键字过滤 + 本地切页
            this.allRows = (res.data.data && res.data.data.list) || [];
            this.housePage.pageNo = 1;
            this.applyPage();
          }
        })
        .catch(err => {
          console.log(err);
        });
    },
    addHouse() {
      this.houseEdit = emptyHouse();
      this.cityOptions = [];
      this.countyOptions = [];
      this.houseDialogVisible = true;
    },
    edit(row) {
      this.houseEdit = {
        id: row.id,
        province: row.province || "",
        city: row.city || "",
        county: row.county || "",
        address: row.address || "",
        money: row.money == null ? "" : row.money,
        area: row.area == null ? "" : row.area,
        houseType: row.houseType || "",
        floor: row.floor == null ? "" : row.floor,
        buildTime: row.buildTime || "",
        rentType: row.rentType == null ? 0 : row.rentType,
        peopleNum: row.peopleNum == null ? 1 : row.peopleNum,
        describe: row.describe || "",
        latitude: row.latitude == null ? null : Number(row.latitude),
        longitude: row.longitude == null ? null : Number(row.longitude),
        picList: (row.picList || []).map(pic => ({
          id: pic.id,
          name: pic.name,
          url: pic.url,
          type: pic.type,
          state: pic.state
        })),
        tagIds: (row.tagList || []).map(tag => tag.id)
      };
      this.syncAreaOptions();
      this.houseDialogVisible = true;
    },
    cancelEdit() {
      this.houseDialogVisible = false;
    },
    resetHouseDialog() {
      this.saving = false;
      if (this.$refs.houseEdit) {
        this.$refs.houseEdit.clearValidate();
      }
    },
    syncAreaOptions() {
      const province = findAreaOption(this.provinceOptions, this.houseEdit.province);
      if (province) this.houseEdit.province = province.value;
      this.cityOptions = province ? province.children || [] : [];
      const city = findAreaOption(this.cityOptions, this.houseEdit.city);
      if (city) this.houseEdit.city = city.value;
      this.countyOptions = city ? city.children || [] : [];
      const county = findAreaOption(this.countyOptions, this.houseEdit.county);
      if (county) this.houseEdit.county = county.value;
    },
    handleProvinceChange(value) {
      this.houseEdit.city = "";
      this.houseEdit.county = "";
      const province = findAreaOption(this.provinceOptions, value);
      this.cityOptions = province ? province.children || [] : [];
      this.countyOptions = [];
    },
    handleCityChange(value) {
      this.houseEdit.county = "";
      const city = findAreaOption(this.cityOptions, value);
      this.countyOptions = city ? city.children || [] : [];
    },
    openMapPicker() {
      this.mapPick = {
        latitude: this.houseEdit.latitude == null ? null : Number(this.houseEdit.latitude),
        longitude: this.houseEdit.longitude == null ? null : Number(this.houseEdit.longitude),
        address: this.houseEdit.address || "",
        province: this.houseEdit.province || "",
        city: this.houseEdit.city || "",
        county: this.houseEdit.county || ""
      };
      this.mapDialogVisible = true;
    },
    loadMapScript() {
      if (window.TMap) return Promise.resolve();
      if (this.mapScriptPromise) return this.mapScriptPromise;
      this.mapScriptPromise = new Promise((resolve, reject) => {
        const existing = document.getElementById("tencent-map-script");
        if (existing) {
          if (window.TMap) {
            resolve();
            return;
          }
          existing.addEventListener("load", resolve);
          existing.addEventListener("error", () => reject(new Error("地图脚本加载失败")));
          return;
        }
        const script = document.createElement("script");
        script.id = "tencent-map-script";
        script.src = "https://map.qq.com/api/gljs?v=1.exp&key=" + encodeURIComponent(base.key);
        script.onload = resolve;
        script.onerror = () => reject(new Error("地图脚本加载失败"));
        document.head.appendChild(script);
      });
      return this.mapScriptPromise;
    },
    initMap() {
      this.mapLoading = true;
      this.loadMapScript()
        .then(() => {
          const TMap = window.TMap;
          const container = document.getElementById("house-map");
          if (!TMap || !container) return;
          const lat = this.mapPick.latitude == null ? 23.1291 : Number(this.mapPick.latitude);
          const lng = this.mapPick.longitude == null ? 113.2644 : Number(this.mapPick.longitude);
          if (!this.mapInstance) {
            this.mapInstance = new TMap.Map(container, {
              center: new TMap.LatLng(lat, lng),
              zoom: 15,
              viewMode: "2D"
            });
            this.mapMarker = new TMap.MultiMarker({
              id: "house-pick-marker",
              map: this.mapInstance,
              styles: {
                pick: new TMap.MarkerStyle({
                  width: 26,
                  height: 36,
                  anchor: { x: 13, y: 36 },
                  src: "https://mapapi.qq.com/web/lbs/javascriptGL/demo/img/markerDefault.png"
                })
              },
              geometries: []
            });
            this.mapInstance.on("click", this.handleMapClick);
          } else {
            this.mapInstance.setCenter(new TMap.LatLng(lat, lng));
          }
          if (this.mapPick.latitude != null) {
            this.setMapMarker(Number(this.mapPick.latitude), Number(this.mapPick.longitude));
          }
        })
        .catch(err => {
          console.error(err);
          this.$message.error("地图加载失败，请检查网络或腾讯地图 Key 配置");
        })
        .then(() => {
          this.mapLoading = false;
        });
    },
    handleMapClick(evt) {
      if (!evt || !evt.latLng) return;
      const lat = Number(evt.latLng.getLat().toFixed(6));
      const lng = Number(evt.latLng.getLng().toFixed(6));
      this.pickMapPoint(lat, lng);
    },
    pickMapPoint(lat, lng) {
      this.mapPick.latitude = lat;
      this.mapPick.longitude = lng;
      this.setMapMarker(lat, lng);
      this.reverseGeocode(lat, lng);
    },
    setMapMarker(lat, lng) {
      if (!this.mapMarker || !window.TMap) return;
      this.mapMarker.setGeometries([
        {
          id: "pick",
          styleId: "pick",
          position: new window.TMap.LatLng(lat, lng)
        }
      ]);
      if (this.mapInstance) {
        this.mapInstance.setCenter(new window.TMap.LatLng(lat, lng));
      }
    },
    reverseGeocode(lat, lng) {
      this.mapResolving = true;
      this.$jsonp("https://apis.map.qq.com/ws/geocoder/v1/", {
        location: lat + "," + lng,
        key: base.key,
        get_address: 1,
        output: "jsonp"
      })
        .then(res => {
          if (!res || res.status !== 0 || !res.result) return;
          const result = res.result;
          const component = result.address_component || {};
          const adInfo = result.ad_info || {};
          const formatted = result.formatted_addresses || {};
          this.mapPick.address = formatted.recommend || formatted.standard_address || result.address || "";
          this.mapPick.province = component.province || adInfo.province || "";
          this.mapPick.city = component.city || adInfo.city || "";
          this.mapPick.county = component.district || adInfo.district || "";
        })
        .catch(err => {
          console.warn("逆地址解析失败", err);
        })
        .then(() => {
          this.mapResolving = false;
        });
    },
    locateCurrent() {
      this.mapResolving = true;
      this.$jsonp(base.getLocationUrl, { key: base.key, output: "jsonp" })
        .then(res => {
          if (!res || res.status !== 0 || !res.result || !res.result.location) {
            throw new Error((res && res.message) || "定位失败");
          }
          const location = res.result.location;
          this.pickMapPoint(Number(location.lat.toFixed(6)), Number(location.lng.toFixed(6)));
        })
        .catch(err => {
          console.warn(err);
          this.$message.error("定位失败，请手动在地图上选择位置");
        })
        .then(() => {
          this.mapResolving = false;
        });
    },
    confirmMapPick() {
      if (this.mapPick.latitude == null || this.mapPick.longitude == null) return;
      this.houseEdit.latitude = Number(this.mapPick.latitude);
      this.houseEdit.longitude = Number(this.mapPick.longitude);
      const province = findAreaOption(this.provinceOptions, this.mapPick.province);
      if (province) {
        this.houseEdit.province = province.value;
        this.cityOptions = province.children || [];
        const city = findAreaOption(this.cityOptions, this.mapPick.city);
        if (city) {
          this.houseEdit.city = city.value;
          this.countyOptions = city.children || [];
          const county = findAreaOption(this.countyOptions, this.mapPick.county);
          if (county) this.houseEdit.county = county.value;
        }
      }
      if (!this.houseEdit.address || !this.houseEdit.address.trim()) {
        this.houseEdit.address = this.mapPick.address || "";
      }
      this.mapDialogVisible = false;
      this.$message.success("已回填房源位置");
    },
    destroyMap() {
      if (this.mapInstance) {
        try {
          this.mapInstance.destroy();
        } catch (e) {
          console.warn(e);
        }
      }
      this.mapInstance = null;
      this.mapMarker = null;
    },
    beforePicUpload(file) {
      if (!/^image\//.test(file.type)) {
        this.$message.error("只能上传图片文件");
        return false;
      }
      if (file.size > 10 * 1024 * 1024) {
        this.$message.error("单张图片不能超过 10MB");
        return false;
      }
      if (this.houseEdit.picList.length >= 6) {
        this.$message.error("最多上传 6 张图片");
        return false;
      }
      return true;
    },
    uploadHousePic(options) {
      const file = options.file;
      if (!this.beforePicUpload(file)) return;
      const formData = new FormData();
      formData.append("file", file);
      axios
        .post(base.baseUrl + "/houseResource/uploadPic", formData, {
          headers: { token: localStorage.getItem("token") || "" }
        })
        .then(res => {
          const body = res.data || {};
          if (body.code === "200" || body.code === 200) {
            this.houseEdit.picList.push({
              id: "new-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
              name: file.name,
              url: body.data,
              type: 5,
              state: 1
            });
            this.$message.success("图片上传成功");
            if (options.onSuccess) options.onSuccess(body);
          } else {
            this.$message.error(body.message || "图片上传失败");
            if (options.onError) options.onError(new Error(body.message || "图片上传失败"));
          }
        })
        .catch(err => {
          console.error(err);
          this.$message.error("图片上传失败，请检查网络或登录状态");
          if (options.onError) options.onError(err);
        });
    },
    removePic(index) {
      this.houseEdit.picList.splice(index, 1);
    },
    picUrl(url) {
      if (!url) return "";
      if (/^http(s)?:\/\//.test(url)) return url;
      if (url.indexOf("/images/") === 0) return base.baseUrl + url;
      return base.picLocal + url;
    },
    saveHouseForm(formName) {
      this.$refs[formName].validate(valid => {
        if (!valid) return false;
        this.saving = true;
        let params = {
          province: this.houseEdit.province,
          city: this.houseEdit.city,
          county: this.houseEdit.county,
          address: this.houseEdit.address,
          money: Number(this.houseEdit.money),
          area: Number(this.houseEdit.area),
          houseType: this.houseEdit.houseType,
          floor: Number(this.houseEdit.floor),
          buildTime: this.houseEdit.buildTime,
          rentType: Number(this.houseEdit.rentType),
          peopleNum: Number(this.houseEdit.peopleNum),
          describe: this.houseEdit.describe,
          picList: this.houseEdit.picList.map(pic => ({
            name: pic.name || "",
            url: pic.url
          })),
          // 后端 addHouseTags 取的是 tagId，这里只传关系，不需要 name/rgb
          tagList: (this.houseEdit.tagIds || []).map(tagId => ({ tagId: tagId }))
        };
        if (this.houseEdit.latitude != null) params.latitude = Number(this.houseEdit.latitude);
        if (this.houseEdit.longitude != null) params.longitude = Number(this.houseEdit.longitude);
        if (this.houseEdit.id) params.id = this.houseEdit.id;
        this.$network
          .saveHouse(params)
          .then(res => {
            if (res.data.code == "200") {
              this.$message.success(res.data.message);
              this.houseDialogVisible = false;
              this.findHousePage();
            } else {
              this.$message.error(res.data.message);
            }
          })
          .catch(err => {
            console.log(err);
          })
          .then(() => {
            this.saving = false;
          });
      });
    },
    adoptHouse(row) {
      this.$confirm("确定通过该房源的审核吗？", "提示", {
        confirmButtonText: "确定",
        cancelButtonText: "取消",
        type: "warning"
      })
        .then(() => {
          this.$network
            .saveHouse({ id: row.id, state: 1 })
            .then(res => {
              if (res.data.code == "200") {
                this.$message.success("审核通过");
                this.findHousePage();
              }
            })
            .catch(err => {
              console.log(err);
            });
        })
        .catch(() => {
          this.$message({ type: "info", message: "已取消操作" });
        });
    },
    deleteHouse(id) {
      this.$confirm("是否删除该房源?", "警告", {
        confirmButtonText: "确定",
        cancelButtonText: "取消",
        type: "warning"
      })
        .then(() => {
          this.$network.deleteHouse({ id: id }).then(res => {
            if (res.data.code == "200") {
              this.$message.success(res.data.message);
              this.findHousePage();
            } else {
              this.$message.error(res.data.message);
            }
          });
        })
        .catch(() => {
          this.$message({ type: "info", message: "已取消删除" });
        });
    }
  },
  mounted() {
    this.findHousePage();
    this.$network.findAllJson({ type: "house_type" }).then(res => {
      if (res.data.code == "200") {
        this.houseTypeList = res.data.data;
      }
    });
    // 标签库：用于房源绑标签（AI 推荐按标签名匹配偏好）
    this.$network.findAllTags({}).then(res => {
      if (res.data.code == "200") {
        this.tagOptions = res.data.data || [];
      }
    });
  },
  beforeDestroy() {
    this.destroyMap();
  }
};
</script>

<style scoped>
.houseManage {
  padding: 20px;
  background: #f5f7fb;
  min-height: calc(100vh - 60px);
  box-sizing: border-box;
}

.page-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  margin-bottom: 16px;
}

.page-title {
  font-size: 22px;
  font-weight: 700;
  color: #1f2d3d;
  letter-spacing: 0.5px;
}

.page-sub {
  margin-top: 4px;
  font-size: 13px;
  color: #8492a6;
}

.filter-card,
.table-card {
  background: #ffffff;
  border: 1px solid #edf1f7;
  border-radius: 12px;
  box-shadow: 0 4px 16px rgba(31, 45, 61, 0.04);
}

.filter-card {
  padding: 14px 18px 4px;
  margin-bottom: 16px;
}

.table-card {
  padding: 8px 18px 16px;
}

.searchHouse {
  float: left;
}

.searchHouse .el-form-item {
  margin-bottom: 10px;
}

.searchHouse .el-input,
.searchHouse .el-select {
  width: 180px;
}

.table-cover {
  width: 52px;
  height: 40px;
  border-radius: 7px;
  display: block;
}

.table-cover-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  background: #f2f5fa;
  color: #b4bfd0;
  font-size: 18px;
}

.el-table {
  font-size: 13px;
}

.el-pagination {
  margin-top: 14px;
  text-align: right;
}

.dialog-lead {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: -6px 0 2px;
  padding: 10px 12px;
  border-radius: 10px;
  background: #f6f9ff;
  color: #5c6b82;
  font-size: 13px;
}

.lead-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #2f7cf6;
  flex-shrink: 0;
}

.house-form {
  margin-top: 4px;
  text-align: left;
}

.form-section {
  padding: 18px 0 0;
  border-bottom: 1px dashed #edf1f7;
  margin-bottom: 4px;
  text-align: left;
}

.section-head-text {
  flex: 1;
  text-align: left;
}

.section-head-text h4 {
  margin: 0;
  color: #1f2d3d;
  font-size: 15px;
  font-weight: 600;
  line-height: 22px;
  text-align: left;
}

.section-head-text p {
  margin: 2px 0 0;
  color: #98a4b5;
  font-size: 12px;
  line-height: 18px;
  text-align: left;
}

.form-section-last {
  border-bottom: none;
  padding-bottom: 2px;
}

.section-head {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  margin-bottom: 12px;
}

.section-no {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 24px;
  border-radius: 8px;
  background: #eaf2ff;
  color: #2f7cf6;
  font-size: 12px;
  font-weight: 700;
  flex-shrink: 0;
}

.full-width {
  width: 100%;
}

/deep/ .house-form .el-form-item {
  margin-bottom: 14px;
}

/deep/ .house-form .el-form-item__label {
  display: block;
  float: none;
  width: 100%;
  padding: 0 0 6px;
  color: #5d6b7e;
  font-size: 13px;
  line-height: 20px;
  text-align: left;
}

/deep/ .house-form .el-form-item__content {
  line-height: normal;
}

.location-picked {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: -4px 0 12px;
  padding: 10px 12px;
  border-radius: 10px;
  background: #f0f7ee;
  border: 1px solid #e1efdd;
}

.location-icon {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  background: #ffffff;
  color: #67a34f;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.location-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.location-copy strong {
  color: #41653a;
  font-size: 13px;
  font-weight: 600;
}

.location-copy span {
  color: #6e8567;
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pic-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}

.pic-card,
.pic-uploader,
.pic-add {
  width: 118px;
  height: 88px;
  border-radius: 10px;
  overflow: hidden;
  position: relative;
}

.pic-card {
  border: 1px solid #edf1f7;
  background: #f7f9fc;
}

.pic-image {
  width: 100%;
  height: 100%;
  display: block;
}

.cover-flag {
  position: absolute;
  left: 6px;
  top: 6px;
  padding: 1px 6px;
  border-radius: 5px;
  background: rgba(47, 124, 246, 0.92);
  color: #ffffff;
  font-size: 11px;
  line-height: 18px;
}

.pic-remove {
  position: absolute;
  right: 5px;
  top: 5px;
  width: 22px;
  height: 22px;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.48);
  color: #ffffff;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
}

.pic-remove:hover {
  background: rgba(0, 0, 0, 0.7);
}

.pic-uploader {
  border: 1px dashed #cbd7e6;
  background: #fafcff;
}

.pic-uploader:hover {
  border-color: #2f7cf6;
}

.pic-add {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  color: #6e7f95;
  font-size: 12px;
  cursor: pointer;
}

.pic-add i {
  font-size: 22px;
  color: #8fa5c1;
}

.pic-add small {
  color: #a9b5c6;
  font-size: 11px;
}

.pic-tip {
  margin: 10px 0 0;
  color: #98a4b5;
  font-size: 12px;
}
.pic-tip i {
  margin-right: 3px;
}
</style>

<style>
.house-dialog {
  border-radius: 16px;
  overflow: hidden;
  max-width: 94vw;
}

.house-dialog .el-dialog__header {
  padding: 24px 28px 10px;
}

.house-dialog .el-dialog__title {
  color: #1f2d3d;
  font-size: 20px;
  font-weight: 700;
  letter-spacing: 0.5px;
}

.house-dialog .el-dialog__body {
  padding: 8px 28px 0;
  max-height: 68vh;
  overflow-y: auto;
  text-align: left;
}

.house-dialog .el-dialog__footer {
  padding: 14px 28px 20px;
}

.house-dialog-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.footer-hint {
  color: #98a4b5;
  font-size: 12px;
}

.footer-hint i {
  color: #67a34f;
  margin-right: 4px;
}

.map-dialog {
  border-radius: 16px;
  overflow: hidden;
  max-width: 94vw;
}

.map-dialog .el-dialog__header {
  padding: 22px 24px 10px;
}

.map-dialog .el-dialog__title {
  color: #1f2d3d;
  font-size: 19px;
  font-weight: 700;
}

.map-dialog .el-dialog__body {
  padding: 8px 24px 0;
}

.map-dialog .el-dialog__footer {
  padding: 14px 24px 20px;
}

.map-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
}

.map-tip {
  color: #6e7f95;
  font-size: 12px;
}

.map-tip i {
  color: #2f7cf6;
  margin-right: 3px;
}

.house-map {
  width: 100%;
  height: 410px;
  border-radius: 12px;
  overflow: hidden;
  background: #eef3f8;
}

.map-result {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 10px;
  padding: 10px 12px;
  border: 1px solid #e7edf5;
  border-radius: 10px;
  background: #f8fbff;
}

.map-result-icon {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  background: #eaf2ff;
  color: #2f7cf6;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.map-result-main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.map-result-main strong {
  color: #3f4f63;
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.map-result-main span {
  color: #98a4b5;
  font-size: 12px;
}

.map-empty-tip {
  margin-top: 10px;
  color: #a9b5c6;
  font-size: 12px;
}

@media (max-width: 900px) {
  .houseManage {
    padding: 12px;
  }

  .filter-card {
    padding: 12px 12px 2px;
  }

  .table-card {
    padding: 8px 12px 12px;
  }

  .house-dialog-footer {
    flex-direction: column-reverse;
    align-items: flex-start;
  }
}
</style>
