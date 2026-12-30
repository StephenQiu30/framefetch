import { PageHeader } from '@/components/layout/page-header';
import { PageNavigation } from '@/components/layout/page-navigation';
import { SectionNavigation } from '@/components/layout/section-navigation';
import { SplitLayout } from '@/components/layout/split-layout';
import { breadcrumbList, JsonLd } from '@/components/seo/json-ld';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { publicMetadata } from '@/lib/public-metadata';
import { absoluteUrl, siteConfig, sourceRepositories } from '@/lib/site';

const title = '关于帧取 Framefetch：开源个人视频工具的定位、原则与边界';
const description =
  '帧取 Framefetch 是 MIT 开源、可自托管的视频解析、剧本文档处理与 AI 视频分析项目。了解它面向谁、采用哪些工程原则、如何处理内容授权，以及服务端与移动端仓库的关系。';
export const metadata = publicMetadata(title, description, '/about/');

const audiences = [
  {
    name: '创作者',
    text: '整理自己拥有或已获授权的素材，用分镜、场景与关键帧证据复盘作品结构。',
  },
  {
    name: '内容研究者',
    text: '把视频与剧本文档组织为可追踪的任务，并导出 Markdown / DOCX 报告用于审阅。',
  },
  {
    name: '开发者',
    text: '在自己的基础设施上运行 FastAPI、Next.js 与 Worker，通过 OpenAPI 契约扩展 Web 或移动端。',
  },
];

const principles = [
  {
    name: '可恢复',
    text: 'PostgreSQL 保存任务事实，Transactional Outbox 保证数据库状态与消息意图一致；实时连接只用于展示进度。',
  },
  {
    name: '可隔离',
    text: '下载、媒体命令与 AI 长任务不在 HTTP 请求进程中执行，Runner 经过阻断私网的受控出口代理。',
  },
  {
    name: '可验证',
    text: 'Provider 返回值不会直接成为最终文件；Worker 重新解析并校验格式、时长、大小与 SHA-256 后才写入存储。',
  },
  {
    name: '可自托管',
    text: '数据保存在部署者配置的基础设施中，项目不依赖官方托管服务，也不内置第三方追踪器。',
  },
];

export default function AboutPage() {
  const structuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'AboutPage',
        '@id': absoluteUrl('/about/#webpage'),
        url: absoluteUrl('/about/'),
        name: title,
        description,
        inLanguage: 'zh-CN',
        isPartOf: { '@id': absoluteUrl('/#website') },
        about: { '@id': absoluteUrl('/#software') },
      },
      breadcrumbList([
        { name: siteConfig.name, path: '/' },
        { name: '关于', path: '/about/' },
      ]),
    ],
  };

  return (
    <article className="inner-page flex flex-col gap-10">
      <div>
        <JsonLd data={structuredData} />
        <PageNavigation fallbackHref="/" />
        <PageHeader
          description="一个可以自己部署的开源视频工作台。整理有权使用的视频与剧本，在同一个地方查看素材、分镜和分析报告。"
          size="lg"
          title="关于帧取"
        />
      </div>

      <SectionNavigation
        items={[
          { id: 'audience', title: '适用人群' },
          { id: 'principles', title: '设计原则' },
          { id: 'boundaries', title: '使用边界' },
          { id: 'repositories', title: '源代码' },
        ]}
        label="关于帧取目录"
      />

      <SplitLayout>
        <section
          aria-labelledby="audience-title"
          className="flex flex-col gap-4"
          id="audience"
          tabIndex={-1}
        >
          <h2 className="type-page-title text-foreground" id="audience-title">
            帧取为谁而做？
          </h2>
          <ul className="flex flex-col gap-3">
            {audiences.map(({ name, text }) => (
              <li key={name}>
                <Card size="sm">
                  <CardHeader>
                    <CardTitle>{name}</CardTitle>
                    <CardDescription>{text}</CardDescription>
                  </CardHeader>
                </Card>
              </li>
            ))}
          </ul>
        </section>

        <section
          aria-labelledby="principles-title"
          className="flex flex-col gap-4"
          id="principles"
          tabIndex={-1}
        >
          <h2 className="type-page-title text-foreground" id="principles-title">
            为什么采用异步工作流架构？
          </h2>
          <ul className="flex flex-col gap-3">
            {principles.map(({ name, text }) => (
              <li key={name}>
                <Card size="sm">
                  <CardHeader>
                    <CardTitle>{name}</CardTitle>
                    <CardDescription>{text}</CardDescription>
                  </CardHeader>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      </SplitLayout>

      <section aria-labelledby="boundaries-title" id="boundaries" tabIndex={-1}>
        <Alert>
          <AlertTitle id="boundaries-title">下载与使用边界</AlertTitle>
          <AlertDescription className="mt-2 flex flex-col gap-2">
            <p>
              默认只处理用户有权使用、公开、免费且非 DRM 的 HTTP(S)
              内容。账号身份不扩张下载范围，受保护的内容可通过有权处理的本地文件导入。私网
              URL、任意 yt-dlp 参数和 shell 输入始终禁止。
            </p>
            <p>
              MIT
              许可证授予软件的使用、修改和分发权，不代表授予第三方媒体的下载、复制或分析权。项目不提供官方
              SaaS、公共演示站或服务可用性 SLA。
            </p>
          </AlertDescription>
        </Alert>
      </section>

      <section
        aria-labelledby="repositories-title"
        className="flex flex-col gap-4"
        id="repositories"
        tabIndex={-1}
      >
        <h2 className="type-page-title text-foreground" id="repositories-title">
          源码在哪里？
        </h2>
        <ul className="grid gap-4 md:grid-cols-3">
          {sourceRepositories.map(({ name, href, text }) => (
            <li key={name}>
              <Card className="h-full" size="sm">
                <CardHeader>
                  <CardTitle>
                    <Button asChild className="h-auto p-0" variant="link">
                      <a href={href}>{name}</a>
                    </Button>
                  </CardTitle>
                  <CardDescription>{text}</CardDescription>
                </CardHeader>
              </Card>
            </li>
          ))}
        </ul>
        <p className="text-sm leading-relaxed text-muted-foreground">
          项目由{' '}
          <a
            className="text-foreground underline-offset-4 hover:underline"
            href={siteConfig.maintainer.url}
          >
            {siteConfig.maintainer.name}
          </a>{' '}
          维护，欢迎通过 Issue 或 Pull Request 参与 Provider
          适配、前端与移动端体验、AI 报告、测试和文档建设。安全问题请按{' '}
          <a
            className="text-foreground underline-offset-4 hover:underline"
            href={`${siteConfig.repositoryUrl}/blob/main/SECURITY.md`}
          >
            安全策略
          </a>{' '}
          私下报告。
        </p>
      </section>
    </article>
  );
}
