package com.wt.hrentSystem.hrent.entity.dto;

import com.wt.hrentSystem.common.entity.BaseEntity;
import com.wt.hrentSystem.hrent.entity.Tag;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class TagDto  extends BaseEntity<Tag> {
    //标签名字
    private String name;
    //标签颜色rgb(0,0,0)
    private String rgb;
    //标签状态(0:待审核，1:已通过，2，未通过)
    private String state;

    //房源id
    private String houseId;
    //标签id
    private String tagId;

    /** [P0-04] 标签 id 只允许这些字符：它会被拼进 SQL 的 in (...) 列表（现已参数化，双保险） */
    private static final java.util.regex.Pattern SAFE_ID =
            java.util.regex.Pattern.compile("^[A-Za-z0-9_-]{1,64}$");

    public static boolean isValidId(String id) {
        return id != null && SAFE_ID.matcher(id).matches();
    }
}
