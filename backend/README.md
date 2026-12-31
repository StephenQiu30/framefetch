# Framefetch 单视频下载服务

面向可信本机的开发环境。只提交本人有权保存的公开单视频。服务无鉴权，原始链接保存在 PostgreSQL，请勿提交含私人信息或凭据的地址，也不要将端口转发到公网。

## 启动

从 backend 目录执行。需要 Docker Compose 和 OpenSSL。首次生成凭据后保留 .env，避免与持久卷中的口令不一致。

```sh
test -f .env || sh init-env.sh
docker compose build migrate
docker compose up -d
docker compose ps -a
```

migrate 一次性执行 Alembic，正常完成后退出。API、relay、worker 共用构建产物。PostgreSQL 映射到本机 15439，Kafka 和 MinIO 仅供容器网络访问。用 docker compose stop 停止。源码变更后重复构建与启动步骤。

## 使用

访问 [本机接口文档](http://127.0.0.1:18111/docs)。下例使用 Internet Archive 的公开预告片，会创建真实任务、占用带宽并保留文件。

```sh
api=http://127.0.0.1:18111/api/downloads
curl --json '{"url":"https://archive.org/details/big-buck-bunny-trailer"}' "$api"
id='替换为响应中的任务标识'
curl --fail "$api/$id"
# completed 后领取
curl --fail "$api/$id/file" -o "$id.mp4"
shasum -a 256 "$id.mp4"
ffmpeg -v error -xerror -i "$id.mp4" -f null -
```

只有任务模块写入 queued、running、completed、failed。任务与待发事件同时提交，relay 确认 Kafka 发送结果。worker 认领后确认消费位点，过期时任务模块更换事件标识。下载、验片、上传是执行步骤。完成前领取返回 409，已完成但对象暂不可读时返回 503。

## 验证与限制

在本地 Compose 启动后执行。测试需要 uv 和 Python，数据库测试使用外层回滚事务。

```sh
uv sync --frozen --python 3.12
uv run ruff check
uv run ruff format --check
uv run pytest -q
uv run alembic check
```

- 选取带音画的单文件 HTTP(S) MP4。要求来源有独立时长，并提供公开可用标记或可匿名读取的 Internet Archive 作品元数据。未支持单独预览、登录、分片和分离音画。来源访问权由自用者核实。
- 本地默认 MAX_BYTES=536870912、TIMEOUT_SECONDS=600、MAX_RETRIES=2。媒体子进程超时后预留 120 秒租期供对象操作。到期后旧结果不能登记，孤立对象暂需人工核对。可在 .env 设置后重新运行 docker compose up -d。
- 默认检查 Python 网络连接的目标地址。仅当可信代理使用 198.18.0.0/15 合成地址时，才在本机 .env 设置 ALLOW_FAKE_DNS=1。该模式依赖代理的出口限制。应用检查不能替代网络隔离。
- 通过 docker compose logs relay worker 排查消息与执行进程。单节点环境无高可用承诺。
