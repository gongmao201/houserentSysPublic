# sec-p0 · A 线（安全与一致性）变更记录

基线：`63c5cf6` · 分支：`feat/sec-p0` · 工作区：`hrent-sec`
契约：`rejectReason`（1–100 字必填）/ `aiGenerated: true` / AI 指标四件套

---

## M1 SEC-01 消息删除越权

**问题**
- `MessageDao.xml` delete 使用 `where 1=1 + <if id>`：空 id 软删全表 `sys_message`。
- `MessageController.delete` 无 id 校验、无归属校验，任意登录用户可删他人消息。
- `MenuDao.xml` / `DictDao.xml` 同款 `where 1=1` 删除。
- `findPersonalMessagePage` 无 LIMIT，个人消息全量回传。

**改法**
- 三处 delete：`where 1=1` → `where 1=0`（空参必须 0 行）。
- `MessageController.delete`：id 非空校验；仅收件人本人或管理员可删；错误返回沿用 `ResponseResult(ResponseCodeCanstants.FAILED, msg)`。
- `findPersonalMessagePage` 补 `limit #{page.start}, #{page.pageSize}`（PERF-02 中归本文件的一处）。

**文件**
- `hrent-api/src/main/resources/mapper/common/MessageDao.xml`
- `hrent-api/src/main/resources/mapper/common/MenuDao.xml`
- `hrent-api/src/main/resources/mapper/common/DictDao.xml`
- `hrent-api/src/main/java/com/wt/hrentSystem/common/controller/MessageController.java`

**验证**
| 命令/用例 | 结果 |
|---|---|
| `grep -A6 '<delete id="delete">'` 三文件 | ✅ 均为 `1=0` |
| 全仓 mapper grep `1=1` | ✅ 剩余命中均在 SELECT WHERE 或注释，无 delete 全表退化 |
| `./mvnw -q compile -DskipTests` | ✅ 通过 |
| 空 id 调 `/message/delete`（待联调） | 未验证：SQL 层 `1=0` 保证 0 行，Controller 另有 id 非空拦截 |
| 租客 A 删租客 B 消息（待联调） | 未验证：Controller 归属校验已落地 |

**风险**
- `UserDao.xml` / `HouseRentingDao.xml` / `HouseResourceDao.xml` / `TagDao.xml` 的 delete 已在前轮按 P0-09 修过（`1=0` 守卫），不在本线白名单，未改动。
- `CollectionDao.xml` 仍为物理 delete，属 M2 范围。
