# =============================================================================
# hrent-api 镜像：Maven 构建 -> Temurin 17 运行
# 说明：
#   - pom 的 java.version=1.8，用 JDK17 编译到 8 字节码，已在 CI/本机验证可编译；
#     运行时用 Temurin 17（与仓库开发环境一致）。
#   - 上传目录固定 /app/static/images，由 docker-compose 的 upload-data 卷持久化。
#   - 装 curl 仅用于健康检查（/actuator/health 在 9090 管理端口）。
# =============================================================================

FROM maven:3.9-eclipse-temurin-17 AS build
WORKDIR /build

# 先只拷 pom，尽量复用依赖层；go-offline 失败不阻断（部分插件按需下载）
COPY pom.xml ./
RUN mvn -B -q -DskipTests dependency:go-offline || true

COPY src ./src
RUN mvn -B -q -DskipTests package

FROM eclipse-temurin:17-jre-jammy

ENV TZ=Asia/Shanghai \
    LANG=C.UTF-8 \
    JAVA_OPTS="-Xms256m -Xmx512m -Dfile.encoding=UTF-8 -Duser.timezone=Asia/Shanghai"

RUN apt-get update \
    && apt-get install -y --no-install-recommends curl tzdata \
    && ln -snf /usr/share/zoneinfo/$TZ /etc/localtime \
    && echo $TZ > /etc/timezone \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=build /build/target/hrent-0.0.1-SNAPSHOT.jar /app/app.jar
RUN mkdir -p /app/static/images

EXPOSE 8888 9090
ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -jar /app/app.jar"]
