<template>
  <div class="menuManage">
    <!-- 统一页面头：标题 + 一句话说明（样式在 App.vue 全局 .page-head） -->
    <div class="page-head">
      <div>
        <div class="page-title">菜单管理</div>
        <div class="page-sub">按角色配置左侧导航；改动后需重新登录生效</div>
      </div>
    </div>

    <el-tabs type="card" v-model="tableTabsValue">
      <el-tab-pane label="菜单管理" name="menuManage">
        <el-row>
          <el-col :span="8">
            <el-select v-model="chooseRole" placeholder="请选择" @change="selectChange">
              <el-option
                v-for="item in roleList"
                :key="item.id"
                :label="item.label"
                :value="item.value">

              </el-option>
            </el-select>
            <div class="menuTitle">为角色分配菜单</div>
            <div class="TreeMenu" v-loading="loading">
              <el-alert
                v-if="treeErr"
                type="error"
                :closable="false"
                show-icon
                :title="treeErr.message || '菜单树获取失败'"
                style="margin-bottom: 8px"
              >
                <el-button size="mini" type="primary" icon="el-icon-refresh" @click="loadAllMenus">重试</el-button>
              </el-alert>
              <el-tree
                :data="allMenuList"
                :props="props"
                :default-expanded-keys="[2, 6]"
                :default-checked-keys="haveMenu"
                show-checkbox
                node-key="id"
                ref="tree">

              </el-tree>
              <el-empty
                v-if="!loading && !treeErr && allMenuList.length === 0"
                description="暂无菜单"
                :image-size="60"
              ></el-empty>
            </div>
            <el-button type="primary" @click="getCheckedNodes">保存</el-button>
          </el-col>
          <el-col :span="8"></el-col>
          <el-col :span="8"></el-col>
        </el-row>
      </el-tab-pane>

    </el-tabs>
  </div>
</template>

<script>
export default {
  name: "MenuManage",
  data(){
    return{
      allMenuList:[],
      loading:false,
      treeErr:null,
      props: {
        label: 'name',
        children:'children',
        value:'id',
      },
      tableTabsValue:'menuManage',
      chooseRole:'2',
      roleList:[],
      haveMenu:[]
    }
  },
  methods:{
    selectChange(data){
      //通过选中的角色到数据库中查询该角色对应的菜单
      let params = {
        roleId:data
      }
      this.chooseRole = data
      this.$network.findRoleMenu(params).then(res=>{
        // console.log(res.data.data)
        // this.haveMenu = res.data.data;
        this.$refs.tree.setCheckedKeys(res.data.data)
      }).catch(err=>{
        console.log(err)
      })
    },
    getCheckedNodes(){
      //获取已选择的菜单
      let list = this.$refs.tree.getCheckedNodes();
      //未选任何菜单时不能提交：后端 keepRoleMenu 会先删掉该角色全部菜单再插入，
      //空列表会直接 ArrayIndexOutOfBounds（500），且角色菜单已被清空
      if(!list || list.length === 0){
        this.$message.warning("请至少选择一个菜单再保存");
        return;
      }
      //将id改变，将remake字段设置为id，id重新获取
      for (let i = 0;i<list.length;i++){
        list[i].remake = list[i].id;
        //生成随机id
        let ranId = Number(Math.random().toString().substr(3,36) + Date.now()).toString(36);
        //再次循环数组，设置parentId
        for (let j = i+1;j<list.length;j++){
          if(list[j].parentId==list[i].id){
            list[j].parentId = ranId;
          }
        }
        list[i].id=ranId;
        //将菜单中的roleId设置为下拉框中的值
        list[i].roleId = this.chooseRole;
      }
      console.log(list)
      //想后端发送请求，保存菜单
      let params = {
        menuList:list
      }
      this.$network.keepRoleMenu(params).then(res=>{
        if(res.data.code=='200'){
          this.$message({
            message:'保存成功',
            type:'success'
          })
        }else{
          this.$message({
            message:'保存失败',
            type:'error'
          })
        }
        //重置菜单信息（重新拉一遍“全量菜单模板”，保证保存后树上的 id 与 remake 同步）
        this.loadAllMenus();
        //查询当前下拉框选中的角色的菜单
        params = {
          roleId:this.chooseRole
        }
        this.$network.findRoleMenu(params).then(res=>{
          this.haveMenu = res.data.data;
        }).catch(err=>{
          console.log(err)
        })
      }).catch(err=>{
        console.log(err)
      })
    },
    /**
     * 全量菜单（用于“为角色分配菜单”的树）。
     * 原实现取 roleId=999 的“模板菜单”，但库里没有任何 role_id=999 的记录，
     * 树永远是空的、保存还会把角色菜单删空。这里改为取全部菜单后按 url 去重。
     */
    loadAllMenus(){
      this.loading = true;
      this.treeErr = null;
      this.$network.findMenu({ system:1 }).then(res=>{
        this.allMenuList = this.dedupeMenus((res.data && res.data.data) || []);
      }).catch(err=>{
        console.log(err)
        this.treeErr = err || new Error('菜单树获取失败');
      }).then(()=>{
        this.loading = false;
      })
    },
    dedupeMenus(tree){
      const seen = {};
      const result = [];
      (tree || []).forEach(node=>{
        const key = node.url || node.name;
        if(seen[key]){
          //同一 url 只保留一份，子节点合并进去
          const target = seen[key];
          (node.children || []).forEach(child=>{
            const dup = target.children.filter(c=>c.url === child.url)[0];
            if(!dup){ target.children.push(Object.assign({}, child)); }
          });
          return;
        }
        const copy = Object.assign({}, node, {
          children: (node.children || []).map(c=>Object.assign({}, c))
        });
        seen[key] = copy;
        result.push(copy);
      });
      return result;
    }
  },
  beforeMount() {
    this.loadAllMenus();
    //从字典中取出角色信息
    let params = {
      type:'hrent_role_type'
    }
    this.$network.findAllJson(params).then(res=>{
      this.roleList = res.data.data
    }).catch(err=>{
      console.log(err)
    })
    //通过选中的角色到数据库中查询该角色对应的菜单
    params = {
      roleId:this.chooseRole
    }
    this.$network.findRoleMenu(params).then(res=>{
      this.haveMenu = res.data.data;
    }).catch(err=>{
      console.log(err)
    })

  }
}
</script>

<style scoped>
.menuTitle{
  float: left;
  font-family: 华文楷体;
  font-size: var(--font-xl);
  color: var(--brand-primary);
}
</style>
