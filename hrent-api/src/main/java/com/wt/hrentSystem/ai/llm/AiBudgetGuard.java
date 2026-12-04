package com.wt.hrentSystem.ai.llm;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import javax.annotation.Resource;

/**
 * 日预算护栏：全局 200K、单用户 20K（可配）。
 * 超限不抛 500，也不调用模型，直接让上层走规则/模板降级，保证业务 200。
 */
@Component
public class AiBudgetGuard {

    private static final Logger log = LoggerFactory.getLogger(AiBudgetGuard.class);

    @Resource
    private AiCallLogDao callLogDao;

    @Resource
    private AiProperties properties;

    public Decision check(String userId) {
        AiProperties.Budget budget = properties.getBudget();
        long globalUsed = callLogDao.usedTokensToday(null);
        if (budget.getDailyTokens() > 0 && globalUsed >= budget.getDailyTokens()) {
            log.warn("AI 全局日预算已用尽 used={} limit={}，本次降级为规则", globalUsed, budget.getDailyTokens());
            return Decision.deny("GLOBAL_BUDGET_EXCEEDED");
        }
        if (userId != null && !userId.trim().isEmpty()
                && budget.getUserDailyTokens() > 0
                && callLogDao.userTokensToday(userId) >= budget.getUserDailyTokens()) {
            log.warn("AI 用户日预算已用尽 userId={} limit={}，本次降级为规则", userId, budget.getUserDailyTokens());
            return Decision.deny("USER_BUDGET_EXCEEDED");
        }
        return Decision.allow();
    }

    public static class Decision {
        private final boolean allowed;
        private final String reason;

        private Decision(boolean allowed, String reason) {
            this.allowed = allowed;
            this.reason = reason;
        }

        static Decision allow() {
            return new Decision(true, null);
        }

        static Decision deny(String reason) {
            return new Decision(false, reason);
        }

        public boolean isAllowed() {
            return allowed;
        }

        public String getReason() {
            return reason;
        }
    }
}
