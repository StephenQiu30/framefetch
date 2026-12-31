import type { GenerateServiceProps } from '@umijs/openapi';

const origin = process.env.FRAMEFETCH_API_ORIGIN || 'http://127.0.0.1:18111';

// The CLI catches generation errors, so signal invalid contracts to the shell.
function rejectContract(message: string): never {
  process.exitCode = 1;
  throw new Error(message);
}

export default {
  schemaPath:
    process.env.OPENAPI_SCHEMA_PATH || new URL('/openapi.json', origin).href,
  serversPath: './src/api',
  projectName: 'generated',
  namespace: 'FramefetchApi',
  requestImportStatement:
    "import { request, type RequestOptions } from '@/api/request';",
  requestOptionsType: 'RequestOptions',
  hook: {
    afterOpenApiDataInited(document) {
      const { paths, components } = document;
      const create = paths['/api/downloads']?.post;
      const status = paths['/api/downloads/{job_id}']?.get;
      const file = paths['/api/downloads/{job_id}/file']?.get?.responses[200];
      if (!file || !('content' in file) || !file.content?.['video/mp4']) {
        rejectContract('文件领取缺少 video/mp4 响应');
      }
      for (const [operation, code] of [
        [create, 202],
        [status, 200],
      ] as const) {
        const response = operation?.responses[code];
        const schema =
          response && 'content' in response
            ? response.content?.['application/json']?.schema
            : undefined;
        const model =
          schema && '$ref' in schema
            ? components?.schemas?.[schema.$ref.split('/').at(-1)!]
            : schema;
        const fields =
          model && 'properties' in model ? model.properties : undefined;
        if (!operation || !response || !fields?.id || !fields.status) {
          rejectContract(`下载接口 ${code} 响应缺少 id 或 status`);
        }
        // Umi 1.14 reads default, 200 and 201 only.
        operation.responses.default = response;
      }
      delete paths['/api/downloads/{job_id}/file'];
      return document;
    },
  },
} satisfies GenerateServiceProps;
