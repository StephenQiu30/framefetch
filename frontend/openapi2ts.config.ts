import type { GenerateServiceProps } from '@umijs/openapi';

export function openApiConfig(
  schemaPath: string,
  serversPath: string,
  fixture: boolean,
): GenerateServiceProps {
  return {
    schemaPath,
    serversPath,
    projectName: 'generated',
    namespace: fixture ? 'FixtureApi' : 'FramefetchApi',
    requestImportStatement:
      "import { request, type RequestOptions } from '@/api/request';",
    requestOptionsType: 'RequestOptions',
    hook: {
      customType(schema, namespace, defaultType) {
        // The generator's global nullable flag turns optional fields into required ones.
        if (schema?.nullable) return `${defaultType(schema, namespace)} | null`;
        return defaultType(schema, namespace);
      },
      afterOpenApiDataInited(document) {
        const issues: string[] = [];
        for (const [path, item] of Object.entries(document.paths)) {
          for (const method of ['get', 'post'] as const) {
            const operation = item[method];
            if (!operation) continue;
            const responses = operation.responses;
            const success = responses[200] ?? responses[201] ?? responses[202];
            const content =
              success && 'content' in success ? success.content : undefined;
            const label = method.toUpperCase() + ' ' + path;
            if (path === '/api/downloads/{job_id}/file') {
              if (!content?.['video/mp4'])
                issues.push(label + ' 缺少 video/mp4');
              // Files use browser streaming, never the JSON client.
              delete item[method];
              continue;
            }
            const schema = content?.['application/json']?.schema;
            const model =
              schema && '$ref' in schema
                ? document.components?.schemas?.[schema.$ref.split('/').at(-1)!]
                : schema;
            const fields =
              model && 'properties' in model ? model.properties : undefined;
            if (!fields || !Object.keys(fields).length)
              issues.push(label + ' 缺少响应字段');
            else if (
              path.startsWith('/api/downloads') &&
              (!fields.id || !fields.status)
            ) {
              issues.push(label + ' 缺少 id 或 status');
            }
            // Umi 1.14 reads default/200/201 only. Select the successful payload
            // in the generator's in-memory copy, preserving the actual HTTP status.
            if (success) responses.default = success;
          }
        }
        if (issues.length) throw new Error(issues.join('\n'));
        return document;
      },
    },
  };
}
