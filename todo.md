# TODO

> 更新：2026-12-30。CNB `.cnb.yml` 是唯一 CI（profile `bun`：main push / PR 跑
> lint / typecheck / test）；GitHub Actions 的校验与反向同步 workflow 已移除，
> 旧状态快照不再保留。

## 待办

- [ ] 用真实 token 端到端验证 CNB / GitLab 适配器。目前只有
      `src/__tests__/sources.spec.ts` 的 mock 测试；CNB 需要 `CNB_TOKEN`，
      GitLab 用 `PRIVATE-TOKEN` 读私有贡献。
      完成判据：两个平台各跑一次 `bun src/cli.ts` 并成功产出 SVG。
- [ ] 评估 GitLab 数据源的长期风险：
      `https://gitlab.com/users/{user}/calendar.json` 是用户主页接口，不是
      `/api/v4` 稳定 API，可能随 GitLab 版本变化。备选方案是改用
      `/api/v4/users/:id/events` 聚合事件并自行分页。
- [x] 给 `action.yml` 的新输入补离线覆盖：`platform` / `cnb_token` /
      `gitlab_token` / `metric` / `days` / `base_url`（见
      `src/__tests__/actionInputs.spec.ts`）；CNB check 跑仓库内 bun 测试、
      类型检查与 lint。
- [ ] 在真实 CNB 流水线里跑一次插件镜像
      `docker.cnb.cool/h1s97x/plugins/contrib-snake:latest`，确认能生成
      `snake.svg` / `snake-dark.svg`。
- [ ] 把外部 workflow 中的 `uses: h1s97x/gh-snake@main` 换成
      `uses: h1s97x/contrib-snake@main`（旧名目前依赖 GitHub 重定向）。
- [ ] 用户侧轮换历史对话里出现过的 CNB 访问令牌，并确认没有写进任何仓库文件。

## 可选

- [ ] 已归档的 `h1s97x/plugins/cnb-snake` 加一条指向新仓库的迁移提示（仓库
      已只读，需先确认能否改描述/文档）。
- [ ] 明确发版规则：`package.json` 为 `3.5.0`、tag 为 `v3.5.0`，后续统一
      bump 与 tag 命名。
