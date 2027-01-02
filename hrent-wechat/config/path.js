const path={
  //用户
  wechatLogin:'wechat/login',
  getLoginData:'user/getLoginData',
  getUserNumber:'wechat/getUserNumber',
  userSave:'user/wechatSave',
  login:'user/loginJson',
  getBaseInfoCount:'user/getBaseInfoCount',

  //房源
  findHousePage:'wechat/findHousePage',
  findHouseByCondition:'wechat/findHouseByCondition',
  getHouseById:'wechat/getHouseById',
  //我看过的房源
  findViewedHousePage:'houseResource/findViewedHousePage',
  //我收藏的房源
  findCollectionHousePage:'houseResource/findCollectionHousePage',
  //我正在租的房源
  findRentingHousePage:'houseResource/findRentingHousePage',


  //标签
  findAllTags:'wechat/findAllTags',

  //排行榜（v2：收藏×3 + 看房×2 + 租房×5）
  houseHot:'api/v2/house/hot',

  //合同（v2：签约前 4 态 + 续租）
  contractMine:'api/v2/contract/mine',
  contractDetail:'api/v2/contract/',
  contractSubmit:'/submit',
  contractTenantConfirm:'/tenant-confirm',
  contractLandlordConfirm:'/landlord-confirm',
  contractSign:'/sign',
  contractCancel:'/cancel',

  //用户
  getUserById:'wechat/getUserById',
  uploadHead:'user/uploadHead',

  //申请
  addViewApply:'applyView/save',
  addRentApply:'applyRent/save',
  getRentApplyByEntity:'applyRent/getByEntity',
  getViewApplyByEntity:'applyView/getByEntity',
  findPersonalViewApply:'applyView/findPersonalViewApply',
  findPersonalRentApply:'applyRent/findPersonalRentApply',
  findViewApplyPage:'applyView/findPage',
  findRentApplyPage:'applyRent/findPage',
  getViewApply:'applyView/wechatGet',
  saveViewApply:'applyView/save',
  getRentApply:'applyRent/wechatGet',
  saveRentApply:'applyRent/save',
  // [P0-07] 审批独立端点（status 由服务端校验归属与状态机）
  approveRentApply:'applyRent/',
  rejectRentApply:'applyRent/',
  rentApplyDeposit:'applyRent/',
  deleteViewApply:'applyView/delete',
  deleteRentApply:'applyRent/delete',
  //支付押金成功
  // [P0-08] paySuccess 已下线：押金状态只能由房东登记或支付回调写入

  //消息
  getNewMessageCount:'message/getNewCount',
  findMessage:'message/findPersonalMessage',
  changeMessage:'message/save',

  //字典
  findDict:'dict/findAllJson',

  //公共
  getSystemResource:'sysCommon/getSystemResource',

  //收藏
  findCollectionList:'collection/findAll',
  saveCollection:'collection/save',
  deleteCollection:'collection/delete',

  //图片
  findAllPic:'pic/findAllJson',

  //v2 账单
  v2BillMine:'api/v2/bill/mine',
  v2BillGet:'api/v2/bill/',
  v2BillMarkPaid:'api/v2/bill/',
  //v2 报修
  v2RepairMine:'api/v2/repair/mine',
  v2RepairCreate:'api/v2/repair',
  v2RepairAction:'api/v2/repair/',
  //v2 租约
  v2LeaseMine:'api/v2/lease/mine',
  //v2 文件上传
  v2FileUpload:'api/v2/file/upload',
  //v2 AI
  v2AiRecommend:'api/v2/ai/recommend',
  v2AiFeedback:'api/v2/ai/feedback',
  //v2 聊天（chat-mvp）
  v2ChatConversations:'api/v2/chat/conversations',
  v2ChatPrefix:'api/v2/chat/',
  v2ChatPoll:'api/v2/chat/poll',
  //v2 户型（layout-mvp）：GET/PUT 均以 api/v2/house/{id}/layout 结尾
  v2HouseLayoutPrefix:'api/v2/house/',
  //v2 评价（评分）：租约退租后 30 天内可评价房源/房东，同租约同对象唯一
  ratingSubmit:'api/v2/rating/submit',
  ratingHouses:'api/v2/rating/houses',
  ratingHousePrefix:'api/v2/rating/house/',
  ratingLandlordPrefix:'api/v2/rating/landlord/'
}

module.exports={
  path
}