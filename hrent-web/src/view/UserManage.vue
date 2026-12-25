<template>
  <div class="userManage">
    <!-- 统一页面头：标题 + 一句话说明（样式在 App.vue 全局 .page-head） -->
    <div class="page-head">
      <div>
        <div class="page-title">用户管理</div>
        <div class="page-sub">维护租客、房东与管理员账号；手机号在列表里统一脱敏</div>
      </div>
    </div>

    <el-form :inline="true" :model="formInline" size="mini">
      <el-form-item label="角色:">
        <el-select v-model="formInline.role" placeholder="角色" clearable>
          <el-option
            v-for="item in roleList"
            :value="item.value"
            :label="item.label"
            :key="item.id"
          ></el-option>
        </el-select>
      </el-form-item>
      <el-form-item label="注册时间">
        <el-date-picker
          v-model="formInline.registerTime"
          type="daterange"
          value-format="yyyy-MM-dd HH:mm:ss"
          range-separator="至"
          start-placeholder="开始日期"
          end-placeholder="结束日期"
        >
        </el-date-picker>
      </el-form-item>
      <el-form-item label="查询条件" size="mini">
        <el-input
          v-model="formInline.condition"
          placeholder="用户名或邮箱电话"
          clearable
        ></el-input>
      </el-form-item>
      <el-form-item>
        <el-button type="primary" @click="findUserByCondition" size="small "
          >查询</el-button
        >
        <!-- [UI-16] 补重置 -->
        <el-button @click="resetFind" size="small">重置</el-button>
      </el-form-item>
      <el-form-item>
        <el-button type="primary" @click="openAddUserForm" size="small "
          >增加用户</el-button
        >
      </el-form-item>
    </el-form>
    <ListState
      :loading="loading"
      :error="loadErr"
      :empty="!loading && !loadErr && userList.length === 0"
      empty-text="暂无用户"
      @retry="findUserByCondition"
    >
    <el-table
      :data="userList"
      style="width: 100%;"
      stripe
    >
      <el-table-column type="index" width="60" :index="i => (userPage.pageNo - 1) * userPage.pageSize + i + 1"></el-table-column>
      <!-- 12 列并排必然横向滚动：用户名+角色、邮箱+手机、登录+创建、性别+生日各自合两行，字段一个不删 -->
      <el-table-column prop="name" label="用户" width="130" sortable>
        <template slot-scope="scope">
          <div class="cell-main">{{ scope.row.name }}</div>
          <div class="cell-sub">{{ scope.row.roleStr }}</div>
        </template>
      </el-table-column>
      <el-table-column
        prop="loginName"
        label="登录名"
        width="100"
      ></el-table-column>
      <!-- 不设 width：这一列吃掉剩余宽度，避免表格右侧留白 + 固定列被推到容器最右端 -->
      <el-table-column label="联系方式" min-width="190">
        <template slot-scope="scope">
          <div>{{ scope.row.mobile || "—" }}</div>
          <div class="cell-sub">{{ scope.row.email || "—" }}</div>
        </template>
      </el-table-column>
      <el-table-column label="头像" width="72">
        <template slot-scope="scope">
          <!-- 原来 el-image 50px 塞在 58px 列里，图挂了会把「加载失败」四个字撑进右边「性别」列；
               改成 36px 圆头像 + 姓首字兜底，图片 404 时也只是少一张图 -->
          <el-avatar :size="36" :src="avatarUrl(scope.row)" class="headUrl">
            <span class="headUrl__initial">{{ initialOf(scope.row.name) }}</span>
          </el-avatar>
        </template>
      </el-table-column>
      <el-table-column label="性别/生日" width="110">
        <template slot-scope="scope">
          <div>{{ scope.row.sex == 0 ? "男" : "女" }}</div>
          <div class="cell-sub">{{ scope.row.birthday || "—" }}</div>
        </template>
      </el-table-column>
      <el-table-column label="登录/创建" width="160">
        <template slot-scope="scope">
          <div>{{ scope.row.loginTime || "—" }}</div>
          <div class="cell-sub">{{ scope.row.createDate || "—" }}</div>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="120">
        <template v-slot="scope">
          <div class="op-cell">
            <el-button
              size="mini"
              type="primary"
              icon="el-icon-edit"
              title="编辑"
              @click="edit(scope.row)"
            ></el-button>
            <el-button
              size="mini"
              type="warning"
              icon="el-icon-delete"
              title="删除"
              :loading="deletingId === scope.row.id"
              @click="deleteUser(scope.row.id)"
            ></el-button>
          </div>
        </template>
      </el-table-column>
    </el-table>
    </ListState>
    <el-pagination
      @size-change="sizeChange"
      @current-change="currentChange"
      @prev-click="prevClick"
      @next-click="nextClick"
      background
      layout="total,sizes,prev, pager, next"
      :page-sizes="[10, 20, 30, 40]"
      :page-size="userPage.pageSize"
      :current-page="userPage.pageNo"
      :total="userPage.count"
    ></el-pagination>
    <el-dialog title="添加用户" :visible.sync="addUserFormVisible" width="30%">
      <el-form
        :model="addUserForm"
        class="addUserForm"
        :rules="addUserRules"
        ref="addUserForm"
      >
        <el-form-item
          label="用户名："
          :label-width="formLabelWidth"
          prop="name"
        >
          <el-input
            v-model="addUserForm.name"
            autocomplete="off"
            maxLength="20"
          ></el-input>
        </el-form-item>
        <el-form-item
          label="登录名："
          :label-width="formLabelWidth"
          prop="loginName"
        >
          <el-input
            v-model="addUserForm.loginName"
            autocomplete="off"
          ></el-input>
        </el-form-item>
        <el-form-item
          label="密码："
          :label-width="formLabelWidth"
          prop="password1"
        >
          <el-input
            type="password"
            v-model="addUserForm.password1"
            autocomplete="off"
          ></el-input>
        </el-form-item>
        <el-form-item
          label="请再次输入密码："
          :label-width="formLabelWidth"
          prop="password2"
        >
          <el-input
            type="password"
            v-model="addUserForm.password2"
            autocomplete="off"
          ></el-input>
        </el-form-item>
        <el-form-item label="角色：" :label-width="formLabelWidth" prop="role">
          <el-select v-model="addUserForm.role" placeholder="请选择角色">
            <el-option
              v-for="item in roleList"
              :value="item.value"
              :label="item.label"
              :key="item.id"
            ></el-option>
          </el-select>
        </el-form-item>
        <el-form-item label="性别：" :label-width="formLabelWidth" prop="sex">
          <el-select v-model="addUserForm.sex" placeholder="请选择性别">
            <el-option
              v-for="item in sexList"
              :value="item.id"
              :label="item.name"
              :key="item.id"
            ></el-option>
          </el-select>
        </el-form-item>
        <el-form-item label="邮箱：" :label-width="formLabelWidth" prop="email">
          <el-input v-model="addUserForm.email" autocomplete="off"></el-input>
        </el-form-item>
        <el-form-item
          label="手机号："
          :label-width="formLabelWidth"
          prop="mobile"
        >
          <el-input
            maxlength="11"
            v-model.number="addUserForm.mobile"
          ></el-input>
        </el-form-item>
        <el-form-item
          label="出生日期"
          :label-width="formLabelWidth"
          prop="birthday"
          class="is-required"
        >
          <el-date-picker
            v-model="addUserForm.birthday"
            type="date"
            value-format="yyyy-MM-dd"
            placeholder="选择出生日期"
          >
          </el-date-picker>
        </el-form-item>
        <div class="preUserImg">
          <div>
            <el-avatar
              :src="baseUrl + addUserForm.headUrl"
              size="large"
            ></el-avatar>
          </div>
        </div>
        <el-form-item label="头像：" label-width="100px">
          <el-upload
            class="upload-demo"
            drag
            :headers="uploadHeaders"
            :action="uploadHead"
            :on-success="uploadSuccess"
            :before-upload="beforeUpload"
            multiple
          >
            <i class="el-icon-upload"></i>
            <div class="el-upload__text">
              将文件拖到此处，或<em>点击上传</em>
            </div>
            <div class="el-upload__tip" slot="tip">只能上传jpg/png文件</div>
          </el-upload>
        </el-form-item>
      </el-form>
      <div slot="footer" class="dialog-footer">
        <el-button @click="addUserFormVisible = false" size="mini"
          >取 消</el-button
        >
        <el-button type="primary" @click="addUser('addUserForm')" size="mini"
          >确 定</el-button
        >
      </div>
    </el-dialog>
    <el-dialog
      title="修改用户"
      :visible.sync="updateUserFormVisible"
      width="30%"
    >
      <el-form
        :model="updateUserForm"
        class="addUserForm"
        :rules="updateUserRules"
        ref="updateUserForm"
      >
        <el-form-item
          label="用户名："
          :label-width="formLabelWidth"
          prop="name"
        >
          <el-input
            v-model="updateUserForm.name"
            autocomplete="off"
            maxLength="20"
          ></el-input>
        </el-form-item>
        <el-form-item
          label="登录名："
          :label-width="formLabelWidth"
          prop="loginName"
        >
          <el-input
            v-model="updateUserForm.loginName"
            autocomplete="off"
          ></el-input>
        </el-form-item>
        <el-form-item label="角色：" :label-width="formLabelWidth" prop="role">
          <el-select v-model="updateUserForm.role" placeholder="请选择角色">
            <el-option
              v-for="item in roleList"
              :value="item.value"
              :label="item.label"
              :key="item.id"
            ></el-option>
          </el-select>
        </el-form-item>
        <el-form-item label="性别：" :label-width="formLabelWidth" prop="sex">
          <el-select v-model="updateUserForm.sex" placeholder="请选择性别">
            <el-option
              v-for="item in sexList"
              :value="item.id"
              :label="item.name"
              :key="item.id"
            ></el-option>
          </el-select>
        </el-form-item>
        <el-form-item label="邮箱：" :label-width="formLabelWidth" prop="email">
          <el-input
            v-model="updateUserForm.email"
            autocomplete="off"
          ></el-input>
        </el-form-item>
        <el-form-item
          label="手机号："
          :label-width="formLabelWidth"
          prop="mobile"
        >
          <el-input
            maxlength="11"
            v-model.number="updateUserForm.mobile"
          ></el-input>
        </el-form-item>
        <el-form-item
          label="出生日期"
          :label-width="formLabelWidth"
          prop="birthday"
          class="is-required"
        >
          <el-date-picker
            v-model="updateUserForm.birthday"
            type="date"
            value-format="yyyy-MM-dd"
            placeholder="选择出生日期"
          >
          </el-date-picker>
        </el-form-item>
        <div class="preUserImg">
          <div>
            <el-avatar
              :src="baseUrl + updateUserForm.headUrl"
              size="large"
            ></el-avatar>
          </div>
        </div>
        <el-form-item label="头像：" label-width="100px">
          <el-upload
            class="upload-demo"
            drag
            :headers="uploadHeaders"
            :action="uploadHead"
            :on-success="uploadSuccess"
            :before-upload="beforeUpload"
            multiple
          >
            <i class="el-icon-upload"></i>
            <div class="el-upload__text">
              将文件拖到此处，或<em>点击上传</em>
            </div>
            <div class="el-upload__tip" slot="tip">只能上传jpg/png文件</div>
          </el-upload>
        </el-form-item>
      </el-form>
      <div slot="footer" class="dialog-footer">
        <el-button @click="updateUserFormVisible = false" size="mini"
          >取 消</el-button
        >
        <el-button
          type="primary"
          @click="updateUser('updateUserForm')"
          size="mini"
          >确 定</el-button
        >
      </div>
    </el-dialog>
  </div>
</template>

<script>
import { base } from "../config";
import { applyPage } from "../utils/page";
import ListState from "../components/ListState";

export default {
  name: "UserManage",
  components: { ListState },
  data() {
    return {
      baseUrl: base.picLocal,
      uploadHeaders: {},
      loading: false,
      loadErr: null,
      addUserFormVisible: false,
      updateUserFormVisible: false,
      formLabelWidth: "200px",
      uploadHead: base.baseUrl + "/user/uploadHead",
      addUserRules: {
        name: [{ required: true, message: "请输入用户名", trigger: "blur" }],
        loginName: [
          { required: true, message: "请输入登录名", trigger: "blur" }
        ],
        password1: [{ required: true, message: "请输入密码", trigger: "blur" }],
        password2: [
          { required: true, message: "请再次输入密码", trigger: "blur" }
        ],
        email: [
          { required: true, message: "请输入邮箱", trigger: "blur" },
          {
            required: true,
            pattern: /^([a-zA-Z0-9_-])+@([a-zA-Z0-9_-])+(.[a-zA-Z0-9_-])+/,
            message: "请输入正确格式的邮箱",
            trigger: "blur"
          }
        ],
        role: [{ required: true, message: "请选择角色", trigger: "change" }],
        sex: [{ required: true, message: "请选择性别", trigger: "change" }],
        mobile: [
          { required: true, message: "请输入电话号码", trigger: "blur" },
          {
            required: true,
            pattern: /^1\d{10}$/,
            message: "电话号码为11位",
            trigger: "blur"
          }
        ],
        birthday: [
          {
            required: true,
            message: "请选择出生日期",
            trigger: "change"
          }
        ]
      },
      updateUserRules: {
        name: [{ required: true, message: "请输入用户名", trigger: "blur" }],
        loginName: [
          { required: true, message: "请输入登录名", trigger: "blur" }
        ],
        email: [
          { required: true, message: "请输入邮箱", trigger: "blur" },
          {
            required: true,
            pattern: /^([a-zA-Z0-9_-])+@([a-zA-Z0-9_-])+(.[a-zA-Z0-9_-])+/,
            message: "请输入正确格式的邮箱",
            trigger: "blur"
          }
        ],
        role: [{ required: true, message: "请选择角色", trigger: "change" }],
        sex: [{ required: true, message: "请选择性别", trigger: "change" }],
        mobile: [
          { required: true, message: "请输入电话号码", trigger: "blur" },
          {
            required: true,
            pattern: /^1\d{10}$/,
            message: "电话号码为11位",
            trigger: "blur"
          }
        ],
        birthday: [
          { required: true, message: "请选择出生日期", trigger: "change" }
        ]
      },
      addUserForm: {
        name: "",
        loginName: "",
        password1: "",
        password2: "",
        role: "",
        sex: "",
        email: "",
        mobile: "",
        birthday: "",
        headUrl: "/default/head/head.png"
      },
      updateUserForm: {
        name: "",
        loginName: "",
        role: "",
        sex: "",
        email: "",
        mobile: "",
        birthday: "",
        headUrl: "/default/head/head.png"
      },
      sexList: [
        {
          id: "0",
          name: "男"
        },
        {
          id: "1",
          name: "女"
        }
      ],
      defaultHeadUrl: "/default/head/head.png",
      //兜底角色：与字典 hrent_role_type 保持一致（value 取 0/1/2，label 为展示名）
      roleList: [
        {
          id: "0",
          value: "0",
          label: "租户"
        },
        {
          id: "1",
          value: "1",
          label: "房东"
        },
        {
          id: "2",
          value: "2",
          label: "超级管理员"
        }
      ],
      formInline: {
        condition: "",
        role: "",
        date1: null,
        date2: null,
        registerTime: ""
      },
      // [UI-16] 行级删除 loading
      deletingId: "",
      userPage: {
        pageNo: 1,
        pageSize: 10,
        count: 0
      },
      userList: [],
      //后端 findPage 返回的行（服务端分页时即当前页），保留下来供本地模式兜底（见 utils/page.js）
      allRows: [],
      //后端 findPage 返回的真实总数（[A-P1] 服务端分页时用它驱动分页条）
      serverCount: 0,
      //编辑前记录原始生日，未修改时不提交该字段
      updateUserBirthdayOrigin: ""
    };
  },
  methods: {
    addUser(formName) {
      //验证表单合法性
      console.log(this.$refs[formName]);
      this.$refs[formName].validate(valid => {
        if (valid) {
          let roleStr = "";
          //向后端发送请求，增加用户
          this.roleList.forEach(i => {
            if (i.value == this.addUserForm.role) {
              roleStr = i.label;
            }
          });
          let params = {
            name: this.addUserForm.name,
            loginName: this.addUserForm.loginName,
            password: this.addUserForm.password2,
            role: this.addUserForm.role,
            roleStr: roleStr,
            sex: this.addUserForm.sex,
            email: this.addUserForm.email,
            mobile: this.addUserForm.mobile,
            headUrl:
              this.addUserForm.headUrl == this.defaultHeadUrl
                ? ""
                : this.addUserForm.headUrl
          };
          //生日统一成 yyyy-MM-dd 字符串；为空或非法时不传，后端会跳过该列
          let birthday = this.formatBirthday(this.addUserForm.birthday);
          if (birthday) {
            params.birthday = birthday;
          }
          this.$network
            .addUser(params)
            .then(res => {
              if (res.data.code == "200") {
                this.$message.success("添加用户成功！");
                this.findUserByPage();
                this.addUserFormVisible = false;
              } else {
                this.$message.error(res.data.message || "添加用户失败！");
              }
            })
            .catch(err => {
              console.log(err);
            });
        }
      });
    },
    //把日期（Date 或字符串）统一成后端要求的 yyyy-MM-dd 字符串，非法值返回空串
    formatBirthday(value) {
      if (value == null || value === "") {
        return "";
      }
      if (typeof value === "string") {
        return value.slice(0, 10);
      }
      let date = value instanceof Date ? value : new Date(value);
      if (isNaN(date.getTime())) {
        return "";
      }
      let month = ("0" + (date.getMonth() + 1)).slice(-2);
      let day = ("0" + date.getDate()).slice(-2);
      return date.getFullYear() + "-" + month + "-" + day;
    },
    //列表头像地址：存量数据 headUrl 可能是空、相对路径或整条 URL，统一拼成可直接请求的地址
    avatarUrl(row) {
      let head = (row && row.headUrl) || this.defaultHeadUrl;
      if (!head) {
        return "";
      }
      if (/^(https?:)?\/\//.test(head) || head.indexOf("data:") === 0) {
        return head;
      }
      return this.baseUrl + head;
    },
    //头像兜底文字：取姓名首字，避免图挂了只剩一个灰圆
    initialOf(name) {
      let text = String(name || "").trim();
      return text ? text.charAt(0) : "用";
    },
    uploadSuccess(response, file, fileList) {
      if (response.code == "200") {
        if (this.addUserFormVisible) {
          this.addUserForm.headUrl = response.data;
        } else {
          this.updateUserForm.headUrl = response.data;
        }
      } else {
        this.$message.error("上传失败！");
      }
    },
    // [UI-16] 重置查询条件并刷新
    resetFind() {
      this.formInline.condition = "";
      this.formInline.role = "";
      this.formInline.date1 = null;
      this.formInline.date2 = null;
      this.formInline.registerTime = "";
      this.findUserByCondition();
    },
    deleteUser(id) {
      this.$confirm("确定删除用户吗？", "提示", {
        confirmButtonText: "确定",
        cancelButtonText: "取消",
        type: "warning"
      })
        .then(() => {
          //向后端发送请求，删除用户
          let params = {
            id: id
          };
          this.deletingId = id;
          this.$network
            .deleteUser(params)
            .then(res => {
              this.deletingId = "";
              if (res.data.code == "200") {
                this.$message({
                  type: "success",
                  message: "删除成功!"
                });
              } else {
                this.$message.error(res.data.message || "删除失败");
              }
              //删除后刷新列表（原代码调用了不存在的 onSubmit）
              this.findUserByPage();
            })
            .catch(err => {
              this.deletingId = "";
              console.log(err);
            });
        })
        .catch(() => {
          this.$message({
            type: "info",
            message: "已取消删除"
          });
        });
    },
    edit(row) {
      // 列表手机号已脱敏（138****8000），编辑前必须取详情，避免把掩码存回数据库
      this.$network
        .getUser({ id: row.id })
        .then(res => {
          const body = (res && res.data) || {};
          const detail = body.code == "200" && body.data ? body.data : row;
          this.openEditDialog(detail);
        })
        .catch(() => {
          this.openEditDialog(row);
        });
    },
    openEditDialog(user) {
      //拷贝一份，避免直接改表格行（未保存就取消时不会污染列表数据）
      let editForm = Object.assign({}, user);
      if (editForm.headUrl == null) {
        editForm.headUrl = this.defaultHeadUrl;
      }
      editForm.role = editForm.role == null ? "" : editForm.role + "";
      //生日统一成 yyyy-MM-dd 字符串，并记录原值用于判断是否修改
      this.updateUserBirthdayOrigin = this.formatBirthday(editForm.birthday);
      editForm.birthday = this.updateUserBirthdayOrigin;
      this.updateUserForm = editForm;
      this.updateUserFormVisible = true;
    },
    updateUser(formName) {
      //验证表单合法性
      this.$refs[formName].validate(valid => {
        if (valid) {
          let roleStr = "";
          //向后端发送请求，修改用户
          this.roleList.forEach(i => {
            if (i.value == this.updateUserForm.role) {
              roleStr = i.label;
            }
          });
          let params = {
            id: this.updateUserForm.id,
            name: this.updateUserForm.name,
            loginName: this.updateUserForm.loginName,
            role: this.updateUserForm.role,
            roleStr: roleStr,
            sex: this.updateUserForm.sex,
            email: this.updateUserForm.email,
            mobile: this.updateUserForm.mobile,
            headUrl:
              this.updateUserForm.headUrl == this.defaultHeadUrl
                ? ""
                : this.updateUserForm.headUrl
          };
          //生日为空或未修改时不传，后端 <if test="birthday != null"> 会跳过该列
          let birthday = this.formatBirthday(this.updateUserForm.birthday);
          if (birthday && birthday !== this.updateUserBirthdayOrigin) {
            params.birthday = birthday;
          }
          this.$network
            .updateUser(params)
            .then(res => {
              if (res.data.code == "200") {
                this.$message.success("修改用户成功！");
                this.findUserByPage();
                this.updateUserFormVisible = false;
              } else {
                this.$message.error(res.data.message || "修改用户失败！");
              }
            })
            .catch(err => {
              console.log(err);
            });
        }
      });
    },
    // [A-P1] 双模式：后端已 SQL 分页时翻页要重新请求；仍是全量返回时本地切页（见 utils/page.js）
    applyUserPage() {
      applyPage(this, {
        all: this.allRows,
        count: this.serverCount,
        page: this.userPage,
        listKey: "userList"
      });
    },
    sizeChange(val) {
      this.userPage.pageSize = val;
      this.userPage.pageNo = 1;
      if (this.userPage.serverPaged) {
        this.findUserByCondition({ keepPage: true });
        return;
      }
      this.applyUserPage();
    },
    currentChange(val) {
      this.userPage.pageNo = val;
      if (this.userPage.serverPaged) {
        this.findUserByCondition({ keepPage: true });
        return;
      }
      this.applyUserPage();
    },
    //翻页按钮本身会触发 currentChange，这里只按当前页码重绘，不再发请求
    prevClick() {
      if (!this.userPage.serverPaged) {
        this.applyUserPage();
      }
    },
    nextClick() {
      if (!this.userPage.serverPaged) {
        this.applyUserPage();
      }
    },
    openAddUserForm() {
      this.addUserFormVisible = true;
    },
    beforeUpload() {
      if (localStorage.getItem("token")) {
        this.uploadHeaders.token = localStorage.getItem("token");
      }
      console.log(localStorage.getItem("token"));
    },
    findUserByPage() {
      this.findUserByCondition();
    },
    findUserByCondition(opts) {
      // [A-P1] 默认回第 1 页（查询/重置/增删改后），只有「翻页」才保留当前页码
      if (!(opts && opts.keepPage)) {
        this.userPage.pageNo = 1;
      }
      //将查询参数封装为对象
      let params = {
        pageNo: this.userPage.pageNo,
        pageSize: this.userPage.pageSize,
        condition: this.formInline.condition,
        role: this.formInline.role
      };
      //注册时间筛选：el-date-picker 已设 value-format，拿到的是 yyyy-MM-dd HH:mm:ss 字符串
      if (
        Array.isArray(this.formInline.registerTime) &&
        this.formInline.registerTime.length === 2
      ) {
        this.formInline.date1 = this.formInline.registerTime[0];
        //daterange 的结束值是该日 00:00:00，补成 23:59:59 才不会漏掉结束当天注册的用户
        this.formInline.date2 = String(this.formInline.registerTime[1]).replace(
          / 00:00:00$/,
          " 23:59:59"
        );
        params.startTime = this.formInline.date1;
        params.endTime = this.formInline.date2;
      }
      //向后端发送请求
      this.loading = true;
      this.loadErr = null;
      this.$network
        .findUserPage(params)
        .then(res => {
          if (res.data.code == "200") {
            //后端已按 SQL 分页（findList 带 limit + findCount 回填总数），这里直接落地当前页
            this.allRows = (res.data.data && res.data.data.list) || [];
            this.serverCount = Number((res.data.data && res.data.data.count) || 0);
            this.applyUserPage({ keepServer: true });
          } else {
            this.loadErr = new Error(res.data.message || "用户列表获取失败");
          }
        })
        .catch(err => {
          console.log(err);
          this.loadErr = err || new Error("用户列表获取失败");
        })
        .then(() => {
          this.loading = false;
        });
    }
  },
  beforeMount() {
    this.findUserByCondition();
    //通过字典将用户全部查找出来
    //从字典中取出角色信息
    let params = {
      type: "hrent_role_type"
    };
    this.$network
      .findAllJson(params)
      .then(res => {
        //字典接口失败或返回空时保留兜底角色，保证下拉始终有值
        if (
          res.data.code == "200" &&
          Array.isArray(res.data.data) &&
          res.data.data.length > 0
        ) {
          this.roleList = res.data.data;
        }
      })
      .catch(err => {
        console.log(err);
      });
  }
};
</script>

<style scoped>
.preUserImg {
  float: left;
  margin: 10px 20px 10px 10px;
  line-height: 200px;
}
/* 合并列的主/副行（用户名+角色、手机+邮箱、登录+创建、性别+生日） */
.cell-main {
  font-weight: 600;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cell-sub {
  margin-top: 2px;
  font-size: var(--font-caption);
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.headUrl {
  display: block;
  margin: 0 auto;
  background-color: var(--brand-primary-soft);
  color: var(--brand-primary);
  font-size: var(--font-caption);
}
.headUrl__initial {
  line-height: 1;
}
/* 操作列：两个图标按钮横排，窄列下也不换行（换行会把行高撑成两倍，和左侧列错位） */
.op-cell {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  white-space: nowrap;
}
.op-cell .el-button + .el-button {
  margin-left: 0;
}
.upload-demo {
  height: 100px;
  width: 200px;
}
.el-upload-dragger {
  height: 150px;
}
</style>
