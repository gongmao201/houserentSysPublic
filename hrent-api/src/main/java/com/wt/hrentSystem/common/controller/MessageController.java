package com.wt.hrentSystem.common.controller;

import com.wt.hrentSystem.common.config.ResponseCodeCanstants;
import com.wt.hrentSystem.common.entity.Message;
import com.wt.hrentSystem.common.entity.User;
import com.wt.hrentSystem.common.entity.Page;
import com.wt.hrentSystem.common.entity.ResponseResult;
import com.wt.hrentSystem.common.service.MessageService;
import com.wt.hrentSystem.common.util.UserUtils;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import javax.annotation.Resource;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;
import java.util.List;

@RestController
@RequestMapping(value = "message", method = {RequestMethod.GET, RequestMethod.POST})
public class MessageController {
    @Resource
    private MessageService messageService;

    @Autowired
    private UserUtils userUtils;

    /**
     * 根据id查询单条数据
     */
    @RequestMapping(value = "get", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<Message> get(String id){
        Message message = messageService.get(id);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,message,"成功");
    }

    /**
     *分页查询
     */
    @RequestMapping(value = "findPage", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<Page> findPage(Message message, HttpServletRequest request, HttpServletResponse response){
        // [P1-02] 只允许看自己的站内信：原来 findPage 不带任何收件人条件，等于全站消息公开
        scopeToCurrentUser(message, request);
        Page<Message> page = new Page<>(request, response);
        Page<Message> page1 = messageService.findPage(page, message);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,page1,"成功");
    }

    /**
     * 查询所有
     */
    @RequestMapping(value = "findAll", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<List<Message>> findAll(Message message, HttpServletRequest request){
        scopeToCurrentUser(message, request);
        List<Message> list = messageService.findList(message);
        return new ResponseResult<>(ResponseCodeCanstants.SUCCESS,list,"成功");
    }

    /** [P1-02] 非管理员强制 receiverId=当前登录人 */
    private void scopeToCurrentUser(Message message, HttpServletRequest request) {
        User current = userUtils.getUser(request);
        if (current == null || current.getId() == null || current.getId().isEmpty()) {
            return;
        }
        message.setCurrentUser(current);
        if (!userUtils.isAdmin(current)) {
            message.setReceiverId(current.getId());
        }
    }

    /**
     * 增加或修改
     */
    @RequestMapping(value = "save", method = RequestMethod.POST)
    public ResponseResult save(@RequestBody Message message, HttpServletRequest request){
        message.setCurrentUser(userUtils.getUser(request));
        messageService.save(message);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,"成功");
    }

    /**
     * 删除 [SEC-01] 仅收件人本人或管理员可删；id 必填
     */
    @RequestMapping(value = "delete", method = RequestMethod.POST)
    public ResponseResult delete(Message message, HttpServletRequest request){
        if (message == null || message.getId() == null || message.getId().isEmpty()) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "id 不能为空");
        }
        User current = userUtils.getUser(request);
        Message db = messageService.get(message.getId());
        if (db == null) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "消息不存在");
        }
        boolean isAdmin = current != null && userUtils.isAdmin(current);
        boolean isReceiver = current != null && current.getId() != null
                && current.getId().equals(db.getReceiverId());
        if (!isAdmin && !isReceiver) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "无权删除该消息");
        }
        messageService.delete(message);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,"成功");
    }

    /**
     * 获取未读消息（新消息的数量）
     */
    @RequestMapping(value = "getNewCount", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult getNewCount(HttpServletRequest request){
        //创建一个实体类
        Message message = new Message();
        message.setCurrentUser(userUtils.getUser(request));
        Integer newMessageCount = messageService.getNewCount(message);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,newMessageCount,"成功");
    }

    /**
     * 查询个人的信息
     */
    @RequestMapping(value = "findPersonalMessage", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult findPersonalMessage(HttpServletRequest request,@RequestBody Message message,HttpServletResponse response){
        message.setCurrentUser(userUtils.getUser(request));
        Page<Message> page = new Page<>(message.getPageNo(), message.getPageSize());
        Page<Message> page1 = messageService.findPersonalMessagePage(page, message);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,page1,"成功");
    }
}
