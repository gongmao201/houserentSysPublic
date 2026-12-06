# =============================================================================
# hrent-web 镜像：Node 14 构建（Vue2 + webpack3）-> nginx 托管 dist
# 注意：
#   - 仓库 package-lock.json 是 lockfileVersion 3（npm 7+ 生成），Node 14 自带
#     npm 6 无法 npm ci，因此用 npm install 生成依赖后构建。
#   - 产物路径由 hrent-web/config/index.js 固定为 ../dist（即 /app/dist）。
#   - nginx 站点配置不打进镜像，由 docker-compose 挂载
#     deploy/nginx.container.conf 到 /etc/nginx/conf.d/default.conf。
# =============================================================================

FROM node:14-bullseye AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm install --no-audit --no-fund

COPY . .
RUN npm run build

FROM nginx:1.25-alpine

ENV TZ=Asia/Shanghai
RUN ln -snf /usr/share/zoneinfo/$TZ /etc/localtime && echo $TZ > /etc/timezone

COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80
