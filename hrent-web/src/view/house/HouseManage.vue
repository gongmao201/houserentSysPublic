<template>
  <div class="houseManage">
    <!-- [UI-P1-4] 原来是本页私有的 .page-top（只在 HouseManage 出现），其余页面都用全局 .page-head，
         两套结构让页头左边界和间距各自为政；这里统一迁到全局类 -->
    <div class="page-head">
      <div>
        <div class="page-title">房源管理</div>
        <div class="page-sub">发布、审核并维护房源信息</div>
      </div>
      <div class="page-actions">
        <el-button type="primary" icon="el-icon-plus" @click="addHouse">发布房源</el-button>
      </div>
    </div>

    <div class="filter-card">
      <!-- [docs61-2.3] 下拉筛选改 chip：可选值一眼可见、点一下即生效；
           筛选同步写进 URL（可分享 / 可回退 / 再点一次单个撤销），实心主行动仍只留「发布房源」 -->
      <div class="filter-chips">
        <span class="chip-label">状态</span>
        <button
          v-for="s in stateOptions"
          :key="'st-' + s.value"
          type="button"
          class="filter-chip"
          :class="{ 'is-active': searchHouse.state === s.value }"
          :aria-pressed="searchHouse.state === s.value ? 'true' : 'false'"
          @click="setFilter('state', s.value)"
        >{{ s.label }}</button>
      </div>
      <div class="filter-chips">
        <span class="chip-label">户型</span>
        <button
          v-for="t in houseTypeOptions"
          :key="'ht-' + t.value"
          type="button"
          class="filter-chip"
          :class="{ 'is-active': searchHouse.houseType === t.value }"
          :aria-pressed="searchHouse.houseType === t.value ? 'true' : 'false'"
          @click="setFilter('houseType', t.value)"
        >{{ t.label }}</button>
      </div>
      <div class="filter-chips filter-keyword">
        <span class="chip-label">检索</span>
        <el-input
          v-model="searchHouse.condition"
          size="small"
          clearable
          placeholder="地址或房源编号，回车生效"
          class="keyword-input"
          @keyup.enter.native="applyKeyword"
          @clear="applyKeyword"
        ></el-input>
        <el-button size="small" icon="el-icon-refresh" @click="resetSearch">重置</el-button>
        <span class="result-count">共 {{ filteredRows.length }} 套</span>
      </div>
    </div>

    <div class="table-card">
      <ListState
        :loading="loading"
        :error="loadErr"
        :empty="!loading && !loadErr && houseList.length === 0"
        empty-text="无匹配房源"
        @retry="findHousePage"
      >
        <template slot="empty-action">
          <el-button size="small" @click="resetSearch">清空筛选条件</el-button>
        </template>
        <el-table
          :data="houseList"
          :row-class-name="tableRowClassName"
          style="width: 100%"
        >
          <el-table-column type="index" label="#" width="46" :index="i => (housePage.pageNo - 1) * housePage.pageSize + i + 1"></el-table-column>
          <el-table-column label="封面" width="70">
            <template v-slot="scope">
              <el-image
                v-if="scope.row.picList && scope.row.picList.length"
                :src="picUrl(scope.row.picList[0].url)"
                fit="cover"
                class="table-cover"
              >
                <!-- [UI-P1-5] 一屏十几行缩略图并发，加载期给骨架屏而不是白块 -->
                <div slot="placeholder" class="img-skeleton"></div>
                <div slot="error" class="img-fallback table-cover-fallback"><i class="el-icon-picture-outline"></i></div>
              </el-image>
              <div v-else class="table-cover table-cover-empty">
                <i class="el-icon-picture-outline"></i>
              </div>
            </template>
          </el-table-column>
          <!-- 编号/地区/房东/创建时间并入「房源」列三行：
               10 列并排必然横向滚动，信息一条不删，只重排 -->
          <el-table-column prop="createDate" label="房源" min-width="180" sortable>
            <template v-slot="scope">
              <!-- [docs61-2.1 N1] 「新上」角标从评分列迁到这里，评分列只放星级 -->
              <div class="cell-main" :title="scope.row.address">
                <el-tag v-if="ratingMap[scope.row.id] && ratingMap[scope.row.id].isNew" size="mini" type="primary" class="cell-new">新上</el-tag>{{ scope.row.address }}
              </div>
              <div class="cell-sub" :title="rowMeta(scope.row)">{{ rowMeta(scope.row) }}</div>
            </template>
          </el-table-column>
          <!-- 户型/面积/楼层/出租类型并入「规格」列两行 -->
          <el-table-column prop="area" label="规格" width="136" sortable>
            <template v-slot="scope">
              <div>{{ scope.row.houseTypeStr }}</div>
              <div class="cell-sub">
                {{ scope.row.area == null ? "—" : scope.row.area + "㎡" }} ·
                {{ scope.row.floor == null ? "—" : scope.row.floor + "层" }} ·
                {{ scope.row.rentType == 0 ? "整租" : "合租" }}
              </div>
            </template>
          </el-table-column>
          <el-table-column prop="money" label="租金" width="156" sortable align="right">
            <template v-slot="scope"><div class="rent-main"><MoneyText :yuan="scope.row.money"></MoneyText><el-tag v-if="scope.row.officialScore != null" size="mini" type="success" effect="plain" class="verified-tag" :title="'核验分 ' + scope.row.officialScore">已核验</el-tag></div><div class="cell-sub rent-unit">{{ unitPriceText(scope.row) }}</div></template>
          </el-table-column>
          <el-table-column label="评分" width="112" align="center">
            <template v-slot="scope">
              <RatingBadge :house-id="scope.row.id" :preloaded="ratingMap[scope.row.id] || null"></RatingBadge>
            </template>
          </el-table-column>
          <el-table-column label="标签" width="170">
            <template v-slot="scope">
              <!-- 标签窄列里会一字一行竖排叠在一起：改为「最多 2 个 + 溢出计数」，单行不换行 -->
              <!-- 不用 el-tag：Element 的 tag 在 flex 里会被压扁且省略号不生效，改成自带省略号的小胶囊 -->
              <div class="tag-cell">
                <span
                  v-for="tag in (scope.row.tagList || []).slice(0, 2)"
                  :key="tag.id"
                  class="tag-chip"
                  :class="{ 'tag-chip--plain': !tag.rgb }"
                  :style="tag.rgb ? { backgroundColor: tag.rgb } : null"
                  :title="tag.name"
                >{{ tag.name }}</span>
                <span v-if="(scope.row.tagList || []).length > 2" class="tag-more">+{{ scope.row.tagList.length - 2 }}</span>
                <span v-if="!scope.row.tagList || !scope.row.tagList.length" class="tag-empty">无</span>
              </div>
            </template>
          </el-table-column>
          <el-table-column prop="state" label="状态" width="84" sortable>
            <template v-slot="scope">
              <el-tag v-if="scope.row.state == 0" type="warning">审核中</el-tag>
              <el-tag v-if="scope.row.state == 1" type="success">已发布</el-tag>
              <el-tag v-if="scope.row.state == 2" type="info">已出租</el-tag>
            </template>
          </el-table-column>
          <!-- 操作列固定右侧 + 图标化：1280 宽度下四类操作全部可见，不需要横向滚动 -->
          <el-table-column label="操作" width="168">
            <template v-slot="scope">
              <div class="op-cell">
                <el-button
                  class="op-btn"
                  size="mini"
                  icon="el-icon-view"
                  title="详情"
                  aria-label="查看详情"
                  @click="openDetail(scope.row)"
                ></el-button>
                <el-button
                  v-if="scope.row.state == 0"
                  class="op-btn"
                  size="mini"
                  type="success"
                  icon="el-icon-check"
                  title="通过审核"
                  aria-label="通过审核"
                  @click="adoptHouse(scope.row)"
                ></el-button>
                <!-- [docs61-2.1 N9] 行内编辑/删除降为文字按钮，实心不再按行铺开 -->
                <el-button
                  class="op-btn"
                  size="mini"
                  type="text"
                  icon="el-icon-edit"
                  title="编辑"
                  aria-label="编辑房源"
                  @click="edit(scope.row)"
                ></el-button>
                <el-button
                  class="op-btn op-del"
                  size="mini"
                  type="text"
                  icon="el-icon-delete"
                  title="删除"
                  aria-label="删除房源"
                  @click="deleteHouse(scope.row.id)"
                ></el-button>
              </div>
            </template>
          </el-table-column>
        </el-table>
      </ListState>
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

    <!-- 房源详情抽屉（560px）：数据取列表行 + v2 评分，不新增后端接口 -->
    <HouseDetailDrawer :visible.sync="detailVisible" :house="detailHouse" @edit="editFromDrawer"></HouseDetailDrawer>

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
              <span class="location-coords">{{ locationCoords }}</span>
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
              <el-image :src="picUrl(pic.url)" fit="cover" class="pic-image">
                <div slot="placeholder" class="img-skeleton"></div>
                <div slot="error" class="img-fallback"><i class="el-icon-picture-outline"></i></div>
              </el-image>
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
            <!-- AI 融入业务动作：描述框旁一键生成，生成结果需人工采纳后才写入 -->
            <div class="ai-inline">
              <el-button
                size="mini"
                icon="el-icon-magic-stick"
                :loading="aiCopy.loading"
                :disabled="!houseEdit.id"
                @click="runAiCopy"
              >AI 生成描述</el-button>
              <span v-if="!houseEdit.id" class="ai-inline__hint">保存过的房源才能用 AI 生成（需先有房源编号）</span>
            </div>
            <AiSuggestionPanel
              v-if="aiCopy.result || aiCopy.error"
              class="ai-inline-panel"
              title="AI 房源文案"
              desc="仅生成建议，采纳后写入描述框，仍可继续修改"
              :loading="aiCopy.loading"
              :error="aiCopy.error"
              :result="aiCopy.result"
              :adopted="aiCopy.adopted"
              :degraded="aiCopy.result && aiCopy.result.degraded"
              @retry="runAiCopy"
              @adopt="adoptAiCopy"
              @ignore="aiCopy.result = null"
            >
              <template slot="result" slot-scope="s">
                <p class="ai-copy-title">{{ s.result.title }}</p>
                <p class="ai-copy-text">{{ s.result.description }}</p>
                <div class="ai-copy-points">
                  <el-tag v-for="p in (s.result.sellingPoints || [])" :key="p" size="mini" class="ai-copy-point">{{ p }}</el-tag>
                </div>
              </template>
            </AiSuggestionPanel>
          </el-form-item>
        </div>
      </el-form>

      <div slot="footer" class="dialog-footer house-dialog-footer">
        <div class="footer-hint"><i class="el-icon-circle-check"></i> 发布后进入审核，审核通过才会对外展示</div>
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
        <div class="map-search">
          <el-input
            v-model="mapKeyword"
            size="small"
            clearable
            :disabled="!mapKeyReady"
            prefix-icon="el-icon-search"
            placeholder="搜索小区 / 街道 / 地标，回车定位"
            @focus="markMapInteracted"
            @input="markMapInteracted"
            @keyup.enter.native="searchPlace(false)"
            @clear="mapSuggestions = []"
          >
            <el-button slot="append" icon="el-icon-search" :loading="mapSearching" :disabled="!mapKeyReady" @click="searchPlace(false)"></el-button>
          </el-input>
          <ul v-if="mapSuggestions.length" class="map-suggest">
            <li v-for="(s, i) in mapSuggestions" :key="s.id || i" @click="pickSuggestion(s)">
              <div class="map-suggest__title">{{ s.title }}</div>
              <div class="map-suggest__addr">{{ s.address || (s.ad_info && (s.ad_info.city || s.ad_info.province)) || '' }}</div>
            </li>
          </ul>
        </div>
        <el-button size="small" icon="el-icon-location-outline" :loading="mapLocating" :disabled="!mapKeyReady" @click="locateCurrent">定位我附近</el-button>
      </div>
      <div v-if="!mapKeyReady" class="map-inline-error">
        <i class="el-icon-warning-outline"></i>
        <span>未读取到腾讯地图 Key。请在项目根目录 `.env` 配置 `VUE_APP_QQMAP_KEY` 后重新构建。</span>
      </div>
      <div v-else-if="mapError" class="map-inline-error">
        <i class="el-icon-warning-outline"></i>
        <span>{{ mapError }}</span>
        <el-button type="text" @click="retryInitMap">重试</el-button>
      </div>
      <div class="map-tip"><i class="el-icon-position"></i> 点击地图选点不会移动当前视野；搜索结果和“定位我附近”会自动放大到 17 级</div>
      <div id="house-map" class="house-map" v-loading="mapLoading" element-loading-text="地图加载中..."></div>
      <div v-if="mapPick.latitude != null && mapPick.longitude != null" class="map-result">
        <div class="map-result-icon"><i class="el-icon-location"></i></div>
        <div class="map-result-main">
          <strong>{{ mapResolving ? '正在解析地址...' : (mapPick.address || '已选中该位置') }}</strong>
          <span>{{ mapPick.longitude }}, {{ mapPick.latitude }}<template v-if="mapSourceLabel"> · {{ mapSourceLabel }}</template></span>
        </div>
      </div>
      <div v-else class="map-empty-tip">还没有选择位置，请在地图上点击一个点，或点“定位我附近”。</div>
      <div slot="footer" class="dialog-footer">
        <el-button size="small" @click="mapDialogVisible = false">取 消</el-button>
        <el-button size="small" type="primary" :disabled="mapPick.latitude == null || mapPick.longitude == null" @click="confirmMapPick">使用这个位置</el-button>
      </div>
    </el-dialog>
  </div>
</template>

<script>
import axios from "axios";
import chinaArea from "../../assets/china-area.json";
import { base } from "../../config";
import { v2 } from "../../network/v2";
import { applyLocalPage, FULL_FETCH_SIZE } from "../../utils/page";
import ListState from "../../components/ListState";
import RatingBadge from "../../components/RatingBadge";
import AiSuggestionPanel from "../../components/AiSuggestionPanel";
import MoneyText from "../../components/common/MoneyText";
// 详情抽屉含雷达图（ECharts），单独分包，不进首屏
const HouseDetailDrawer = resolve => {
  require.ensure(["../../components/HouseDetailDrawer"], () => {
    resolve(require("../../components/HouseDetailDrawer"));
  });
};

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

/**
 * 把「编码或名称」统一成名称（腾讯地图 suggestion 的 region 只认城市名）：
 * 先在当前层级找，再往下一层找（省 → 市）。
 */
function areaName(options, value) {
  const hit = findAreaOption(options, value);
  if (hit) return hit.label;
  for (let i = 0; i < (options || []).length; i++) {
    const child = findAreaOption(options[i].children || [], value);
    if (child) return child.label;
  }
  return "";
}

export default {
  name: "HouseManage",
  components: { ListState, RatingBadge, HouseDetailDrawer, AiSuggestionPanel, MoneyText },
  data() {
    return {
      // [P2-03] 批量评分快照：houseId -> {displayScore, reviewCount, isNew}
      ratingMap: {},
      searchHouse: {
        state: null,
        houseType: null,
        condition: ""
      },
      loading: false,
      loadErr: null,
      detailVisible: false,
      detailHouse: null,
      housePage: {
        count: 0,
        pageSize: 10,
        pageNo: 1
      },
      houseList: [],
      //关键字只在前端过滤，故整批取回后本地切页（见 findHousePage 的 [A-P1] 注释与 utils/page.js）
      allRows: [],
      houseTypeList: [],
      tagOptions: [],
      provinceOptions: chinaArea,
      cityOptions: [],
      countyOptions: [],
      houseDialogVisible: false,
      saving: false,
      houseEdit: emptyHouse(),
      //AI 房源文案：业务动作内嵌生成，结果需人工采纳才写入描述框
      aiCopy: { loading: false, error: "", result: null, adopted: false },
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
      mapLocating: false,
      mapGeocodeSeq: 0,
      mapLocateSeq: 0,
      mapAutoCenterSeq: 0,
      mapUserInteracted: false,
      mapError: "",
      mapSource: "",
      mapKeyword: "",
      mapSuggestions: [],
      mapSearching: false,
      mapScriptPromise: null,
      mapInstance: null,
      mapMarker: null,
      mapPick: emptyMapPick()
    };
  },
  computed: {
    /** [docs61-2.3] 状态 chip 固定四值；null 表示「全部」 */
    stateOptions() {
      return [
        { value: null, label: "全部" },
        { value: 0, label: "审核中" },
        { value: 1, label: "已发布" },
        { value: 2, label: "已出租" }
      ];
    },
    /** 户型 chip 来自字典（house_type），首项固定「全部」 */
    houseTypeOptions() {
      return [{ value: null, label: "全部" }].concat(this.houseTypeList || []);
    },
    hasLocation() {
      return !!(this.houseEdit.latitude && this.houseEdit.longitude);
    },
    /**
     * 关键字在前端过滤：后端 HouseResourceDao 的 condition 原本只匹配 create_by（房东 id），
     * 已在 SQL 里改成 address/id 模糊匹配；这里仍保留本地过滤，是为了输入即筛、不发请求。
     */
    filteredRows() {
      const kw = String(this.searchHouse.condition || "").trim().toLowerCase();
      const houseType = this.searchHouse.houseType;
      return this.allRows.filter(row => {
        if (houseType !== null && houseType !== undefined && houseType !== "") {
          if (String(row.houseType) !== String(houseType)) {
            return false;
          }
        }
        if (!kw) {
          return true;
        }
        return [row.id, row.address, row.province, row.city, row.county]
          .some(value => String(value || "").toLowerCase().indexOf(kw) >= 0);
      });
    },
    locationText() {
      if (!this.hasLocation) return "";
      const region = [this.houseEdit.province, this.houseEdit.city, this.houseEdit.county]
        .filter(Boolean)
        .join(" ");
      const address = String(this.houseEdit.address || "").trim();
      return [region, address].filter(Boolean).join(" · ") || "已选坐标";
    },
    locationCoords() {
      if (!this.hasLocation) return "";
      return `${Number(this.houseEdit.longitude).toFixed(6)}, ${Number(this.houseEdit.latitude).toFixed(6)}`;
    },
    mapKeyReady() {
      const key = String(base.key || "").trim();
      return !!key && key.indexOf("<YOUR_QQMAP_KEY>") !== 0;
    },
    mapSourceLabel() {
      const labels = {
        browser: "浏览器定位",
        ip: "网络定位",
        search: "搜索结果",
        map: "地图选点",
        saved: "已保存位置"
      };
      return labels[this.mapSource] || "";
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
    /**按「前端过滤后的全量」切当前页（本页一次性取回，见 findHousePage 的 [A-P1] 注释） */
    applyPage() {
      applyLocalPage(this, { all: this.filteredRows, page: this.housePage, listKey: "houseList" });
      //翻到新页后补齐该页评分（评分是按行懒加载的辅助信息）
      this.loadRatings(this.houseList);
    },
    tableRowClassName({ rowIndex }) {
      return rowIndex % 2 === 0 ? "warning-row" : "warning-col";
    },
    resetSearch() {
      this.searchHouse = { state: null, houseType: null, condition: "" };
      this.housePage.pageNo = 1;
      this.syncUrl();
      this.findHousePage();
    },
    /** chip 点击：再点已选中的 chip 等于撤销该项；变化后回第 1 页并同步 URL */
    setFilter(key, val) {
      const next = this.searchHouse[key] === val ? null : val;
      if (next === this.searchHouse[key]) {
        return;
      }
      this.searchHouse[key] = next;
      this.housePage.pageNo = 1;
      this.syncUrl();
      this.findHousePage();
    },
    /**关键字是本地过滤（见 filteredRows），回车 / 清空只重切分页，不重新请求 */
    applyKeyword() {
      this.housePage.pageNo = 1;
      this.syncUrl();
      this.applyPage();
    },
    /**把筛选写进 URL；全空时清掉参数，分享链接不带脏 query */
    syncUrl() {
      const q = this.pickQuery(this.searchHouse);
      if (JSON.stringify(q) === JSON.stringify(this.pickQuery(this.$route.query || {}))) {
        return;
      }
      this.$router.push({ path: this.$route.path, query: q }).catch(() => {});
    },
    /**只保留筛选相关键并归一成字符串，URL 侧与本地状态侧共用同一比较口径 */
    pickQuery(src) {
      const out = {};
      const state = src.state;
      if (state !== null && state !== undefined && state !== "") {
        out.state = String(state);
      }
      const type =
        src.houseType !== null && src.houseType !== undefined && src.houseType !== ""
          ? src.houseType
          : src.type;
      if (type !== null && type !== undefined && type !== "") {
        out.type = String(type);
      }
      const kw = String(src.condition || src.kw || "").trim();
      if (kw) {
        out.kw = kw;
      }
      return out;
    },
    /**从 URL query 回填筛选（深链进入 / 浏览器前进后退） */
    applyRouteQuery() {
      const q = (this.$route && this.$route.query) || {};
      this.searchHouse = {
        state: q.state === undefined || q.state === "" ? null : Number(q.state),
        houseType: q.type ? String(q.type) : null,
        condition: q.kw ? String(q.kw) : ""
      };
    },
    findHousePage() {
      // 关键字不发给后端（后端 condition 语义是房东 id，见 filteredRows 注释），这里只带状态
      // [A-P1] 后端 findPage 已 SQL LIMIT，而关键字只能在前端过滤——两者互斥，
      // 因此本页按 FULL_FETCH_SIZE 一次取回（状态仍下发），再在前端过滤 + 本地切页；
      // 反过来只取 pageSize 行会让关键字只在当前 10 行里生效，结果必然漏数据。
      let params = {
        pageNo: 1,
        pageSize: FULL_FETCH_SIZE
      };
      if (this.searchHouse.state != null) {
        params["state"] = this.searchHouse.state;
      }
      this.loading = true;
      this.loadErr = null;
      return this.$network
        .findHousePageJson(params)
        .then(res => {
          if (res.data.code == "200") {
            //落地本次取回的行，再由 filteredRows 过滤、applyPage 切当前页
            this.allRows = (res.data.data && res.data.data.list) || [];
            this.housePage.pageNo = 1;
            //applyPage 内部会顺带补齐当前页评分（[P2-03]）
            this.applyPage();
          } else {
            this.loadErr = new Error(res.data.message || "房源列表获取失败");
          }
        })
        .catch(err => {
          console.log(err);
          this.loadErr = err || new Error("房源列表获取失败");
        })
        .then(() => {
          this.loading = false;
        });
    },
    /** [P2-03] 批量取当前页评分，失败静默（评分只是辅助信息，不能拖垮列表） */
    loadRatings(rows) {
      const ids = (rows || []).map(item => item && item.id).filter(Boolean);
      if (!ids.length) {
        return;
      }
      v2.houseRatings(ids).then(list => {
        const map = {};
        (list || []).forEach(item => {
          map[item.houseId] = {
            displayScore: item.displayScore,
            reviewCount: item.reviewCount,
            isNew: item.isNew
          };
        });
        this.ratingMap = map;
      }).catch(() => {});
    },

    /**房东名兜底：存量行里 createBy 可能为 null */
    ownerName(row) {
      return row && row.createBy && row.createBy.name ? row.createBy.name : "—";
    },
    /**[docs61-2.3] 副行合成一条「区位 · 编号 · 房东 · 时间」，行高从三行压到两行 */
    /** [docs61-2.6] 双单位价副单位：元/㎡/月，分→元精度走 moneyFen，缺分时回退 money*100 */
    unitPriceText(row) {
      if (!row) {
        return "—";
      }
      const fen = row.moneyFen != null ? row.moneyFen : (row.money != null ? Math.round(row.money * 100) : null);
      if (fen == null || !row.area) {
        return "—";
      }
      const yuan = fen / 100 / row.area;
      return (yuan >= 100 ? Math.round(yuan) : Math.round(yuan * 10) / 10) + " 元/㎡/月";
    },
    rowMeta(row) {
      if (!row) {
        return "—";
      }
      const region = row.bizArea ? (row.county ? row.county + "·" + row.bizArea : row.bizArea) : [row.province, row.city, row.county].filter(Boolean).join("");
      return [region, this.ownerName(row)].filter(Boolean).join(" · ");
    },
    /**打开 560px 详情抽屉：行数据已含全部存量字段，评分由抽屉内按需拉取 */
    openDetail(row) {
      this.detailHouse = row;
      this.detailVisible = true;
    },
    /**
     * AI 推荐卡片点击跳转过来时带 ?houseId=：列表加载完成后自动打开对应房源的详情抽屉。
     * findPage 返回全量行，这里直接按 id 定位，不再额外请求详情接口。
     */
    openFromQuery() {
      const houseId = this.$route.query && this.$route.query.houseId;
      if (!houseId) {
        return;
      }
      const row = this.allRows.filter(item => String(item.id) === String(houseId))[0];
      if (row) {
        this.openDetail(row);
        return;
      }
      this.$message.warning("未在房源列表中找到该房源（可能已删除或不在当前筛选范围内）");
    },
    /**抽屉内「编辑房源」：复用存量编辑弹窗 */
    editFromDrawer(row) {
      this.detailVisible = false;
      this.edit(row);
    },
    addHouse() {
      this.houseEdit = emptyHouse();
      this.cityOptions = [];
      this.countyOptions = [];
      this.resetAiCopy();
      this.houseDialogVisible = true;
    },
    /**AI 房源文案：调用 /ai/listing/copy，只返回建议，不写房源 */
    runAiCopy() {
      if (!this.houseEdit.id) {
        this.$message.warning("请先保存房源，AI 需要房源编号");
        return;
      }
      this.aiCopy.loading = true;
      this.aiCopy.error = "";
      this.aiCopy.adopted = false;
      const self = this;
      v2.listingCopy({ houseId: this.houseEdit.id, tone: "亲和" })
        .then(function (res) {
          self.aiCopy.result = res;
        })
        .catch(function (err) {
          self.aiCopy.result = null;
          self.aiCopy.error = (err && err.message) || "AI 文案生成失败";
        })
        .then(function () {
          self.aiCopy.loading = false;
        });
    },
    /**人工采纳：把 AI 描述写入表单，仍可继续手改 */
    adoptAiCopy(result) {
      if (!result || !result.description) {
        this.$message.warning("AI 结果为空，无法采纳");
        return;
      }
      this.houseEdit.describe = String(result.description).slice(0, 300);
      this.aiCopy.adopted = true;
      this.$message.success("已写入描述框，可继续修改后保存");
    },
    resetAiCopy() {
      this.aiCopy = { loading: false, error: "", result: null, adopted: false };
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
      this.resetAiCopy();
      this.houseDialogVisible = true;
    },
    cancelEdit() {
      this.houseDialogVisible = false;
    },
    resetHouseDialog() {
      this.saving = false;
      this.resetAiCopy();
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
      this.mapSuggestions = [];
      this.mapKeyword = "";
      this.mapError = "";
      this.mapGeocodeSeq += 1;
      this.mapLocateSeq += 1;
      this.mapAutoCenterSeq += 1;
      this.mapUserInteracted = false;
      this.mapResolving = false;
      this.mapLocating = false;
      this.mapSource = this.houseEdit.latitude != null && this.houseEdit.longitude != null ? "saved" : "";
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
      if (!this.mapKeyReady) {
        return Promise.reject(new Error("未配置腾讯地图 Key"));
      }
      if (window.TMap && window.__TMapKey === base.key) return Promise.resolve();
      if (this.mapScriptPromise) return this.mapScriptPromise;
      this.mapScriptPromise = new Promise((resolve, reject) => {
        let settled = false;
        let timer = null;
        const finish = err => {
          if (settled) return;
          settled = true;
          if (timer) clearTimeout(timer);
          if (err) {
            // 失败的 Promise 不能缓存，否则用户点“重试”永远拿到同一个失败结果
            this.mapScriptPromise = null;
            reject(err);
            return;
          }
          window.__TMapKey = base.key;
          resolve();
        };
        const bind = script => {
          script.addEventListener("load", () => finish());
          script.addEventListener("error", () => finish(new Error("地图脚本加载失败，请检查 Key 与域名白名单")));
        };
        timer = setTimeout(() => finish(new Error("地图脚本加载超时，请检查网络")), 15000);

        const existing = document.getElementById("tencent-map-script");
        if (existing) {
          if (window.TMap) {
            finish();
            return;
          }
          bind(existing);
          return;
        }
        const script = document.createElement("script");
        script.id = "tencent-map-script";
        script.async = true;
        script.src = "https://map.qq.com/api/gljs?v=1.exp&key=" + encodeURIComponent(base.key);
        bind(script);
        document.head.appendChild(script);
      });
      return this.mapScriptPromise;
    },
    initMap() {
      this.mapError = "";
      if (!this.mapKeyReady) {
        this.mapLoading = false;
        return;
      }
      if (!this.mapDialogVisible) {
        this.mapLoading = false;
        return;
      }
      this.mapLoading = true;
      this.loadMapScript()
        .then(() => {
          if (!this.mapDialogVisible) return;
          const TMap = window.TMap;
          const container = document.getElementById("house-map");
          if (!TMap) throw new Error("地图脚本未初始化，请稍后重试");
          if (!container) throw new Error("地图容器未就绪，请重新打开弹窗");
          const hasPick = this.mapPick.latitude != null && this.mapPick.longitude != null;
          const lat = hasPick ? Number(this.mapPick.latitude) : 23.1291;
          const lng = hasPick ? Number(this.mapPick.longitude) : 113.2644;
          if (!this.mapInstance) {
            this.mapInstance = new TMap.Map(container, {
              center: new TMap.LatLng(lat, lng),
              // 已有坐标直接放到 17 级（街道/楼栋级），没有坐标先给 12 级看城市轮廓
              zoom: hasPick ? 17 : 12,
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
            if (hasPick && typeof this.mapInstance.setZoom === "function") {
              this.mapInstance.setZoom(17);
            }
          }
          if (this.mapInstance && typeof this.mapInstance.resize === "function") {
            this.mapInstance.resize();
          }
          if (hasPick) {
            this.setMapMarker(Number(this.mapPick.latitude), Number(this.mapPick.longitude));
          } else if ((this.houseEdit.address || "").trim()) {
            // 已经填了详细地址但没有坐标：打开就用它搜一次并自动落点，省掉手动找位置
            this.mapKeyword = this.houseEdit.address;
            this.searchPlace(true);
          } else {
            // 新发布且还没填地址：先用网络位置把地图移到用户所在城市，不自动落点
            this.centerByIp();
          }
        })
        .catch(err => {
          console.error(err);
          this.mapError = (err && err.message) || "地图加载失败，请检查网络或腾讯地图 Key 配置";
          this.$message.error(this.mapError);
        })
        .then(() => {
          this.mapLoading = false;
        });
    },
    retryInitMap() {
      this.mapError = "";
      if (this.mapInstance) {
        try {
          this.mapInstance.destroy();
        } catch (e) {
          console.warn(e);
        }
      }
      this.mapInstance = null;
      this.mapMarker = null;
      this.mapScriptPromise = null;
      const existing = document.getElementById("tencent-map-script");
      if (existing && existing.parentNode) {
        existing.parentNode.removeChild(existing);
      }
      this.initMap();
    },
    markMapInteracted() {
      this.mapUserInteracted = true;
      // 用户一操作就作废仍在路上的“自动居中”和“浏览器定位”，避免回包后把地图拽走
      this.mapAutoCenterSeq += 1;
      this.mapLocateSeq += 1;
    },
    centerMapOn(lat, lng, zoom) {
      if (!this.mapInstance || !window.TMap) return;
      this.mapInstance.setCenter(new window.TMap.LatLng(lat, lng));
      if (zoom && typeof this.mapInstance.setZoom === "function") {
        this.mapInstance.setZoom(zoom);
      }
    },
    centerByIp() {
      const seq = ++this.mapAutoCenterSeq;
      this.locateByIp()
        .then(loc => {
          if (seq !== this.mapAutoCenterSeq) return;
          if (this.mapUserInteracted || !this.mapDialogVisible) return;
          if (!this.mapInstance || this.mapPick.latitude != null || !window.TMap) return;
          this.centerMapOn(loc.lat, loc.lng, 12);
        })
        .catch(err => {
          // 网络定位只用于初始视野，失败不打扰用户
          console.warn("网络位置初始化失败", err);
        });
    },
    handleMapClick(evt) {
      if (!evt || !evt.latLng) return;
      const lat = Number(evt.latLng.getLat().toFixed(6));
      const lng = Number(evt.latLng.getLng().toFixed(6));
      this.pickMapPoint(lat, lng, "map");
    },
    pickMapPoint(lat, lng, source) {
      const nextLat = Number(lat);
      const nextLng = Number(lng);
      if (!isFinite(nextLat) || !isFinite(nextLng)) return;
      if (nextLat < -90 || nextLat > 90 || nextLng < -180 || nextLng > 180) return;
      this.markMapInteracted();
      this.mapLocating = false;
      this.mapSource = source || "map";
      this.mapPick.latitude = nextLat;
      this.mapPick.longitude = nextLng;
      // 新点位先清空旧地址，避免逆解析失败时把上一个位置的地址带到新坐标上
      this.mapPick.address = "";
      this.mapPick.province = "";
      this.mapPick.city = "";
      this.mapPick.county = "";
      this.setMapMarker(nextLat, nextLng);
      // 点图只落 marker，不改中心也不改缩放；一旦 setCenter / setZoom，
      // 整张地图会跳一下，点击的那个点可能直接飞出视野。
      this.reverseGeocode(nextLat, nextLng);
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
      // 注意：这里不再 setCenter。用户点地图选点后如果立刻把地图居中，
      // 整张地图会“跳一下”，看起来像选到了别的地方；只有搜索/定位才主动居中。
    },
    reverseGeocode(lat, lng) {
      if (!this.mapKeyReady) {
        this.mapResolving = false;
        return;
      }
      const seq = ++this.mapGeocodeSeq;
      this.mapResolving = true;
      this.$jsonp("https://apis.map.qq.com/ws/geocoder/v1/", {
        location: lat + "," + lng,
        key: base.key,
        get_address: 1,
        output: "jsonp"
      }, 8000)
        .then(res => {
          if (seq !== this.mapGeocodeSeq) return;
          if (!res || res.status !== 0 || !res.result) {
            throw new Error((res && res.message) || "逆地址解析失败");
          }
          const result = res.result;
          const component = result.address_component || {};
          const adInfo = result.ad_info || {};
          const formatted = result.formatted_addresses || {};
          this.mapPick.address =
            formatted.recommend || formatted.standard_address || result.address || "";
          this.mapPick.province = component.province || adInfo.province || "";
          this.mapPick.city = component.city || adInfo.city || "";
          this.mapPick.county = component.district || adInfo.district || "";
        })
        .catch(err => {
          if (seq === this.mapGeocodeSeq) {
            console.warn("逆地址解析失败", err);
          }
        })
        .then(() => {
          if (seq === this.mapGeocodeSeq) {
            this.mapResolving = false;
          }
        });
    },
    locateByIp() {
      return this.$jsonp(base.getLocationUrl, { key: base.key, output: "jsonp" }, 8000).then(res => {
        if (!res || res.status !== 0 || !res.result || !res.result.location) {
          throw new Error((res && res.message) || "网络定位失败");
        }
        const location = res.result.location;
        const lat = Number(Number(location.lat).toFixed(6));
        const lng = Number(Number(location.lng).toFixed(6));
        if (!isFinite(lat) || !isFinite(lng)) {
          throw new Error("网络定位返回了无效坐标");
        }
        return { lat, lng };
      });
    },
    locateCurrent() {
      if (!this.mapKeyReady) {
        this.$message.error("未配置腾讯地图 Key，无法定位");
        return;
      }
      if (this.mapLocating) return;
      this.markMapInteracted();
      const locateSeq = ++this.mapLocateSeq;
      this.mapLocating = true;
      let finished = false;
      const isActive = () => locateSeq === this.mapLocateSeq && this.mapDialogVisible;
      const done = () => {
        if (finished) return;
        finished = true;
        this.mapLocating = false;
      };
      const useIpLocation = () => {
        this.locateByIp()
          .then(loc => {
            if (!isActive()) return;
            this.pickMapPoint(loc.lat, loc.lng, "ip");
            this.centerMapOn(loc.lat, loc.lng, 17);
            this.$message.info("浏览器定位不可用，已按网络位置定位，请拖动地图确认具体楼栋");
          })
          .catch(err => {
            if (!isActive()) return;
            console.warn(err);
            this.$message.error("定位失败，请在地图上手动选点");
          })
          .then(done);
      };
      if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          position => {
            if (!isActive()) return;
            const lat = Number(Number(position.coords.latitude).toFixed(6));
            const lng = Number(Number(position.coords.longitude).toFixed(6));
            this.pickMapPoint(lat, lng, "browser");
            this.centerMapOn(lat, lng, 17);
            this.$message.success("已定位到当前位置");
            done();
          },
          err => {
            if (!isActive()) return;
            // 浏览器权限被拒、非 HTTPS、超时都走网络定位兜底
            console.warn("浏览器定位失败，降级到网络定位", err);
            useIpLocation();
          },
          { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
        );
        return;
      }
      useIpLocation();
    },
    /**
     * 关键词搜地点（腾讯位置服务 suggestion）
     * @param {Boolean} silent 自动定位场景：不弹提示，直接采用第一条
     */
    searchPlace(silent) {
      if (!this.mapKeyReady) {
        if (!silent) { this.$message.error("未配置腾讯地图 Key，无法搜索地点"); }
        return;
      }
      const keyword = String(this.mapKeyword || "").trim();
      if (!keyword) {
        if (!silent) { this.$message.warning("请输入小区、街道或地标名"); }
        return;
      }
      this.markMapInteracted();
      this.mapSearching = true;
      const params = {
        keyword: keyword,
        key: base.key,
        page_size: 10,
        output: "jsonp"
      };
      // 已经选过城市就限定在本市，避免搜「万达」跳出外地同名地点；
      // houseEdit 里存的是行政区编码，suggestion 的 region 只认城市名，这里统一转一次
      const region =
        areaName(this.cityOptions, this.mapPick.city) ||
        areaName(this.provinceOptions, this.mapPick.city) ||
        areaName(this.provinceOptions, this.mapPick.province);
      if (region) {
        params.region = region;
        params.region_fix = 1;
      }
      this.$jsonp("https://apis.map.qq.com/ws/place/v1/suggestion", params, 8000)
        .then(res => {
          if (!res || res.status !== 0) {
            throw new Error((res && res.message) || "地点搜索失败");
          }
          const list = res.data || [];
          if (!list.length) {
            this.mapSuggestions = [];
            if (!silent) { this.$message.info("没有匹配的地点，换个关键词试试"); }
            return;
          }
          if (silent) {
            this.pickSuggestion(list[0]);
            return;
          }
          this.mapSuggestions = list;
        })
        .catch(err => {
          console.warn(err);
          this.mapSuggestions = [];
          if (!silent) { this.$message.error("地点搜索失败：请检查腾讯地图 Key、WebService 权限与域名白名单"); }
        })
        .then(() => {
          this.mapSearching = false;
        });
    },
    /** 选中联想项：坐标是 POI 级，省市区直接取 ad_info，省一次逆解析 */
    pickSuggestion(item) {
      const loc = item && item.location;
      this.mapSuggestions = [];
      if (!loc) { return; }
      const lat = Number(Number(loc.lat).toFixed(6));
      const lng = Number(Number(loc.lng).toFixed(6));
      this.markMapInteracted();
      this.mapGeocodeSeq += 1;
      this.mapResolving = false;
      this.mapSource = "search";
      this.mapPick.latitude = lat;
      this.mapPick.longitude = lng;
      const title = String(item.title || "").trim();
      const address = String(item.address || "").trim();
      this.mapPick.address =
        [title, address].filter((value, index, list) => value && list.indexOf(value) === index).join(" · ") ||
        this.mapPick.address;
      this.mapPick.province = "";
      this.mapPick.city = "";
      this.mapPick.county = "";
      const ad = item.ad_info || {};
      // suggestion 接口多数时候把省市区放在顶层，少数版本放在 ad_info，两个都兼容
      const province = ad.province || item.province || "";
      const city = ad.city || item.city || province || "";
      const district = ad.district || item.district || "";
      if (province) { this.mapPick.province = province; }
      // 直辖市的 ad_info.city 会是空串，用 province 兜底，否则回填不上市级
      this.mapPick.city = city;
      if (district) { this.mapPick.county = district; }
      this.setMapMarker(lat, lng);
      // 搜索结果不在当前视野内，需要主动把地图移过去
      this.centerMapOn(lat, lng, 17);
    },
    confirmMapPick() {
      const lat = Number(this.mapPick.latitude);
      const lng = Number(this.mapPick.longitude);
      if (!isFinite(lat) || !isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        this.$message.error("还没有选中有效位置，请在地图上点选或重新定位");
        return;
      }
      // 地址逆解析慢或失败都不能挡住“使用这个位置”；
      // 坐标已经有效就立即回填，地址为空时用现有地址/行政区名兜底。
      this.markMapInteracted();
      this.mapGeocodeSeq += 1;
      this.mapResolving = false;
      this.houseEdit.latitude = lat;
      this.houseEdit.longitude = lng;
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
      // 详细地址为空时用地图解析结果补齐；已有门牌号不覆盖，避免把“1栋101室”冲成小区名
      if (!String(this.houseEdit.address || "").trim() && this.mapPick.address) {
        this.houseEdit.address = this.mapPick.address;
      }
      if (!String(this.houseEdit.address || "").trim()) {
        this.houseEdit.address = [this.mapPick.city, this.mapPick.county].filter(Boolean).join("") || "地图选点";
      }
      this.mapDialogVisible = false;
      this.$message.success("已回填位置（" + this.locationCoords + "）");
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
      this.mapSuggestions = [];
      // 关闭弹窗后所有在途请求都作废，避免回包后再次改地址或拉地图
      this.mapGeocodeSeq += 1;
      this.mapLocateSeq += 1;
      this.mapAutoCenterSeq += 1;
      this.mapUserInteracted = false;
      this.mapLoading = false;
      this.mapLocating = false;
      this.mapResolving = false;
      this.mapError = "";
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
  created() {
    // [docs61-2.3] 首屏前先回填 URL 筛选，分享链接打开即是筛好的列表
    this.applyRouteQuery();
  },
  watch: {
    /**前进 / 后退改了 query：回填并重查；值没变直接跳过，防 replace 自触发 */
    "$route.query"(q) {
      if (JSON.stringify(this.pickQuery(q || {})) === JSON.stringify(this.pickQuery(this.searchHouse))) {
        return;
      }
      this.applyRouteQuery();
      this.housePage.pageNo = 1;
      this.findHousePage();
    }
  },
  mounted() {
    this.findHousePage().then(() => this.openFromQuery());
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
  /* [UI-P1-4] 原来是 padding: 20px，而 v2 各页容器是 padding: 0（外层布局已给内边距），
     导致本页内容整体比其它页右移 20px（实测 260 vs 240）。对齐到 0 即与全局一致。 */
  padding: 0;
  background: var(--bg-page);
  min-height: calc(100vh - 60px);
  box-sizing: border-box;
}

/* [UI-P1-4] 原 .page-top / .page-title / .page-sub 三个本地副本已删除，
   统一由 src/App.vue 的全局 .page-head / .page-title / .page-sub 提供，
   避免同一套页头出现两份字号与间距（本地 .page-sub 用的是 --font-table 13px，
   全局用的是 --font-caption 12px）。 */

.filter-card,
.table-card {
  background: var(--bg-card);
  border: 1px solid var(--border-light);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-soft);
}

.filter-card {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 18px;
  padding: 12px 18px;
  margin-bottom: 12px;
}

.table-card {
  padding: 8px 18px 16px;
}

/* [docs61-2.3] chip 筛选行：一组一行，标签固定宽度，chip 圆角胶囊 */
.filter-chips {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}


.chip-label {
  width: 40px;
  flex-shrink: 0;
  font-size: var(--font-caption);
  color: var(--text-secondary);
}

.filter-chip {
  min-height: 32px;
  padding: 6px 14px;
  font-size: var(--font-table);
  line-height: 20px;
  white-space: nowrap;
  color: var(--text-secondary);
  background: var(--bg-card);
  border: 1px solid var(--border-base);
  border-radius: 999px;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease;
}

.filter-chip:hover {
  color: var(--brand-primary);
  border-color: var(--brand-primary);
  background: var(--brand-primary-soft);
}

.filter-chip:active {
  transform: translateY(1px);
}

.filter-chip:focus-visible {
  outline: 2px solid var(--brand-primary);
  outline-offset: 2px;
}

/* 选中态：实心主色 + 白字 + 阴影，一眼可辨（原来浅底蓝字与未选中区分度不足） */
.filter-chip.is-active,
.filter-chip.is-active:hover {
  color: var(--text-inverse);
  background: var(--brand-primary);
  border-color: var(--brand-primary);
  font-weight: 600;
  box-shadow: var(--shadow-glow);
}

.keyword-input {
  width: 220px;
}

.result-count {
  margin-left: auto;
  font-size: var(--font-caption);
  color: var(--text-muted);
}

/* 合并列里的主/副行：一行地址 + 两行辅助信息，替代原来的 4 个独立列 */
.cell-main {
  font-weight: 600;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* [docs61-2.6] 双单位价 + 已核验徽章（徽章前置在价格旁） */
.rent-main {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  white-space: nowrap;
}
/* MoneyText 是子组件，scoped 选择器必须 /deep/ 才能命中它的 span，否则 nowrap 不生效、金额被拆行 */
/deep/ .rent-main .money-text {
  flex-shrink: 0;
  white-space: nowrap;
  font-weight: 600;
}
.verified-tag {
  flex-shrink: 0;
  transform: scale(0.9);
  transform-origin: right center;
}
.rent-unit {
  text-align: right;
  white-space: nowrap;
}
.cell-sub {
  margin-top: 2px;
  font-size: var(--font-caption);
  line-height: 18px;
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* 操作列图标按钮：32px 方钮 + 6px 间距，命中区从 26px 提到 32px（桌面端可点击下限），
   四个操作在 168px 内排开；原生 title 保留，另加 aria-label 供读屏识别 */
.op-cell {
  display: flex;
  align-items: center;
  gap: 6px;
}
.op-cell .el-button + .el-button {
  margin-left: 0;
}
.op-btn {
  width: 32px;
  height: 32px;
  padding: 0;
}
.op-del {
  color: var(--state-danger-text);
}
.cell-new {
  margin-right: 6px;
  vertical-align: 1px;
}

.table-cover {
  width: 56px;
  height: 40px;
  border-radius: var(--radius-tag);
  display: block;
}

.table-cover-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--bg-hover);
  color: var(--text-muted);
  font-size: var(--font-h2);
}

/* 缩略图加载失败时与「无图」保持一致观感，避免出现浏览器默认的碎图标 */
.table-cover-fallback {
  border-radius: var(--radius-tag);
  font-size: var(--font-h2);
}

/* 标签底色来自后端 tag.rgb，文字统一反白；窄列里必须单行 + 省略号，不能竖排 */
.tag-cell {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 4px;
  min-width: 0;
  overflow: hidden;
}

/* 170px 列宽扣掉单元格左右 padding 后约 150px：62+62+4+20 刚好放下「2 个标签 + 计数」 */
.tag-chip {
  display: inline-block;
  flex: 0 0 auto;
  box-sizing: border-box;
  max-width: 62px;
  height: 20px;
  padding: 0 6px;
  overflow: hidden;
  border-radius: 4px;
  color: var(--text-inverse, #fff);
  font-size: 12px;
  line-height: 20px;
  white-space: nowrap;
  text-overflow: ellipsis;
  vertical-align: middle;
}

/* 后端没给 rgb 时不能留「白字透明底」——那样标签在页面上等于消失 */
.tag-chip--plain {
  background-color: var(--brand-primary-soft, #e8f1fe);
  color: var(--brand-primary, #0b6ef8);
}

.tag-more {
  flex: 0 0 auto;
  color: var(--text-muted);
  font-size: var(--font-caption, 12px);
}

.tag-empty {
  color: var(--text-muted);
}

.el-table {
  font-size: var(--font-table);
}

/* [docs61-2.3] 信息位骨架：行高压到 ≤72px，1440x900 首屏可见数据行 ≥10 */
/deep/ .el-table td.el-table__cell,
/deep/ .el-table th.el-table__cell {
  padding: 6px 0;
}

/* Element 默认 .cell 行距 23px，两行内容就是 46px；收到 20 后整行 ≈52px */
/deep/ .el-table .cell {
  line-height: 20px;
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
  border-radius: var(--radius-card);
  background: var(--bg-subtle);
  color: var(--text-secondary);
  font-size: var(--font-table);
}

.lead-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--brand-primary);
  flex-shrink: 0;
}

.house-form {
  margin-top: 4px;
  text-align: left;
}

.form-section {
  padding: 18px 0 0;
  border-bottom: 1px dashed var(--border-light);
  margin-bottom: 4px;
  text-align: left;
}

.section-head-text {
  flex: 1;
  text-align: left;
}

.section-head-text h4 {
  margin: 0;
  color: var(--text-primary);
  font-size: var(--font-sm);
  font-weight: 600;
  line-height: 22px;
  text-align: left;
}

.section-head-text p {
  margin: 2px 0 0;
  color: var(--text-muted);
  font-size: var(--font-caption);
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
  border-radius: var(--radius-card);
  background: var(--brand-primary-soft);
  color: var(--brand-primary);
  font-size: var(--font-caption);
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
  color: var(--text-secondary);
  font-size: var(--font-table);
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
  border-radius: var(--radius-card);
  background: var(--color-success-soft);
  border: 1px solid var(--border-light);
}

.location-icon {
  width: 30px;
  height: 30px;
  border-radius: var(--radius-card);
  background: var(--bg-card);
  color: var(--color-success);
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
  color: var(--text-primary);
  font-size: var(--font-table);
  font-weight: 600;
}

.location-copy span {
  color: var(--text-secondary);
  font-size: var(--font-caption);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.location-copy .location-coords {
  color: var(--text-muted);
  font-family: "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace;
  font-size: var(--font-caption);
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
  border-radius: var(--radius-card);
  overflow: hidden;
  position: relative;
}

.pic-card {
  border: 1px solid var(--border-light);
  background: var(--bg-subtle);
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
  border-radius: var(--radius-btn);
  background: var(--overlay-brand-veil);
  color: var(--text-inverse);
  font-size: var(--font-caption);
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
  background: var(--overlay-dark);
  color: var(--text-inverse);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
}

.pic-remove:hover {
  background: var(--overlay-dark-strong);
}

.pic-uploader {
  border: 1px dashed var(--border-light);
  background: var(--bg-subtle);
}

.pic-uploader:hover {
  border-color: var(--brand-primary);
}

.pic-add {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  color: var(--text-secondary);
  font-size: var(--font-caption);
  cursor: pointer;
}

.pic-add i {
  font-size: var(--font-h1);
  color: var(--text-muted);
}

.pic-add small {
  color: var(--text-muted);
  font-size: var(--font-caption);
}

.pic-tip {
  margin: 10px 0 0;
  color: var(--text-muted);
  font-size: var(--font-caption);
}
.pic-tip i {
  margin-right: 3px;
}

/* 描述框旁的 AI 入口与结果面板 */
.ai-inline {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-top: var(--space-2);
}

.ai-inline__hint {
  font-size: var(--font-caption);
  color: var(--text-muted);
}

.ai-inline-panel {
  margin-top: var(--space-3);
}

.ai-copy-title {
  font-weight: 600;
  color: var(--text-primary);
}

.ai-copy-text {
  margin: var(--space-2) 0;
  line-height: 1.7;
  color: var(--text-secondary);
}

.ai-copy-points {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1);
}

.ai-copy-point {
  margin-right: var(--space-1);
}
</style>

<style>
.house-dialog {
  border-radius: var(--radius-card);
  overflow: hidden;
  max-width: 94vw;
}

.house-dialog .el-dialog__header {
  padding: 24px 28px 10px;
}

.house-dialog .el-dialog__title {
  color: var(--text-primary);
  font-size: var(--font-xl);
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
  color: var(--text-muted);
  font-size: var(--font-caption);
}

.footer-hint i {
  color: var(--color-success);
  margin-right: 4px;
}

.map-dialog {
  border-radius: var(--radius-card);
  overflow: hidden;
  max-width: 94vw;
}

.map-dialog .el-dialog__header {
  padding: 22px 24px 10px;
}

.map-dialog .el-dialog__title {
  color: var(--text-primary);
  font-size: var(--font-xl);
  font-weight: 700;
}

.map-dialog .el-dialog__body {
  padding: 8px 24px 0;
}

.map-dialog .el-dialog__footer {
  position: relative;
  z-index: 2;
  padding: 14px 24px 20px;
}

.map-toolbar {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
}

.map-tip {
  color: var(--text-secondary);
  font-size: var(--font-caption);
  margin-bottom: 10px;
}

.map-inline-error {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
  padding: 10px 12px;
  border: 1px solid var(--state-danger-border);
  border-radius: var(--radius-card);
  background: var(--state-danger-bg);
  color: var(--state-danger-text);
  font-size: var(--font-caption);
  line-height: 1.5;
}

.map-inline-error .el-button {
  flex-shrink: 0;
  color: var(--state-danger-text);
}

/* 地图选点的关键词联想 */
.map-search {
  position: relative;
  flex: 1;
  max-width: 420px;
}

.map-suggest {
  position: absolute;
  z-index: 20;
  top: 100%;
  left: 0;
  right: 0;
  margin: 4px 0 0;
  padding: 4px 0;
  list-style: none;
  background: var(--bg-card);
  border: 1px solid var(--border-base);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-floating);
  max-height: 240px;
  overflow-y: auto;
}

.map-suggest li {
  padding: 6px 12px;
  cursor: pointer;
  line-height: 18px;
}

.map-suggest li:hover {
  background: var(--bg-hover);
}

.map-suggest__title {
  font-size: var(--font-body);
  color: var(--text-primary);
}

.map-suggest__addr {
  font-size: var(--font-caption);
  color: var(--text-muted);
}

.map-tip i {
  color: var(--brand-primary);
  margin-right: 3px;
}

.house-map {
  position: relative;
  z-index: 1;
  width: 100%;
  height: 410px;
  border-radius: var(--radius-card);
  overflow: hidden;
  background: var(--bg-hover);
}

.map-result {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 10px;
  padding: 10px 12px;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-card);
  background: var(--bg-subtle);
}

.map-result-icon {
  width: 30px;
  height: 30px;
  border-radius: var(--radius-card);
  background: var(--brand-primary-soft);
  color: var(--brand-primary);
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
  color: var(--text-secondary);
  font-size: var(--font-table);
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.map-result-main span {
  color: var(--text-muted);
  font-size: var(--font-caption);
}

.map-empty-tip {
  position: relative;
  z-index: 2;
  margin-top: 10px;
  color: var(--text-muted);
  font-size: var(--font-caption);
}
</style>
