const dusk = [
  {
    start: '00:00',
    end: '00:04',
    style: { backgroundSize: '100% auto', backgroundPosition: '50% 50%' },
    zh: [
      '暮色入港',
      '远景',
      '固定',
      '夕阳落在海湾中央，左下方的帆船与右侧灯塔形成对角线，交代归航路线。',
      '外景 · 海湾 · 黄昏',
      '群山渐暗。海面最后一片金光里，一艘帆船正驶向港口。',
    ],
    en: [
      'Into the bay',
      'Wide',
      'Static',
      'The boat and lighthouse form a diagonal across the sunset, tracing the route home.',
      'EXT. BAY — DUSK',
      'The hills fade into shadow. A sailboat crosses the last strip of gold.',
    ],
  },
  {
    start: '00:04',
    end: '00:09',
    style: { backgroundSize: '235% auto', backgroundPosition: '16% 85%' },
    zh: [
      '孤帆渡海',
      '中景',
      '推近',
      '画面收紧，船帆的深色轮廓从金色波光中浮现。船头右侧留出前行的空间。',
      '外景 · 海面 · 黄昏',
      '风鼓起船帆。船身划开水面，倒影碎成细小的光斑。',
    ],
    en: [
      'Under sail',
      'Medium',
      'Push in',
      'The dark sail stands out against the glittering water. Open space ahead of the bow suggests motion.',
      'EXT. WATER — DUSK',
      'The wind fills the sail. The bow breaks the reflection into flecks of light.',
    ],
  },
  {
    start: '00:09',
    end: '00:12',
    style: { backgroundSize: '210% auto', backgroundPosition: '92% 28%' },
    zh: [
      '灯塔引航',
      '中景',
      '右移',
      '视线沿着光束移向岸边。暖黄的灯光呼应开场的落日，为归航给出方向。',
      '外景 · 岬角 · 入夜',
      '灯塔亮起。一束暖光越过山脊，照向海湾。',
    ],
    en: [
      'Beacon',
      'Medium',
      'Pan right',
      'The beam draws the eye to shore. Its warm glow echoes the opening sunset and guides the boat home.',
      'EXT. HEADLAND — NIGHTFALL',
      'The beacon lights up. A warm beam reaches over the hills into the bay.',
    ],
  },
];

const ridge = [
  {
    ...dusk[0],
    zh: [
      '雪线之上',
      '远景',
      '固定',
      '晨光从山谷右侧照亮峭壁，前景的松林衬出雪峰的高度。',
      '外景 · 山谷 · 清晨',
      '山谷还在阴影里，第一道光正越过山脊。',
    ],
    en: [
      'Above the snowline',
      'Wide',
      'Static',
      'The dark forest in front sets off the height of the sunlit peaks.',
      'EXT. VALLEY — DAWN',
      'The valley is still in shadow as light spills over the ridge.',
    ],
  },
  {
    ...dusk[1],
    style: { backgroundSize: '200% auto', backgroundPosition: '16% 96%' },
    zh: [
      '林海',
      '中景',
      '俯移',
      '画面沿山坡下移，深色树梢连成起伏的轮廓。',
      '外景 · 林地 · 清晨',
      '风吹过林梢，谷底笼罩在雾里。',
    ],
    en: [
      'Tree line',
      'Medium',
      'Tilt down',
      'The camera follows the slope to a jagged line of pines.',
      'EXT. FOREST — DAWN',
      'Wind rises in the pines above a bank of mist.',
    ],
  },
  {
    ...dusk[2],
    style: { backgroundSize: '174% auto', backgroundPosition: '72% 0%' },
    zh: [
      '日照金山',
      '近景',
      '推近',
      '山峰亮面与背阴面相接，形成贯穿画面的斜线。',
      '外景 · 山顶 · 日出',
      '金色的光线掠过雪面，照出山脊的轮廓。',
    ],
    en: [
      'First light',
      'Close',
      'Push in',
      'The divide between shade and light cuts diagonally across the peak.',
      'EXT. SUMMIT — SUNRISE',
      'Amber light traces the crest of the mountain.',
    ],
  },
];
const city = [
  {
    ...dusk[0],
    zh: [
      '灯火初上',
      '全景',
      '固定',
      '河道横贯前景，桥梁把城市两岸连在一起。',
      '外景 · 江岸 · 夜',
      '暮色里，桥上的灯一盏盏亮起。',
    ],
    en: [
      'Lights on',
      'Wide',
      'Static',
      'A bridge connects the two banks across the foreground.',
      'EXT. RIVER — NIGHT',
      'Lamps flicker on across the span.',
    ],
  },
  {
    ...dusk[1],
    zh: [
      '水面倒影',
      '中景',
      '下移',
      '灯光在水面形成短促的横线，和楼群竖直的轮廓形成呼应。',
      '外景 · 江面 · 夜',
      '细碎的金光随波漂向下游。',
    ],
    en: [
      'Reflections',
      'Medium',
      'Tilt down',
      'Streaks of reflected light contrast with the vertical skyline.',
      'EXT. WATER — NIGHT',
      'Flecks of gold drift downstream.',
    ],
  },
  {
    ...dusk[2],
    style: { backgroundSize: '190% auto', backgroundPosition: '80% 39%' },
    zh: [
      '最后一扇窗',
      '近景',
      '推近',
      '取景收至大楼的窗格，零星的暖色灯光成为视线落点。',
      '外景 · 街区 · 夜',
      '街道渐渐安静，高处仍有几盏灯亮着。',
    ],
    en: [
      'Last window',
      'Close',
      'Push in',
      'The frame closes in on a few warm squares of light.',
      'EXT. BLOCK — NIGHT',
      'Streets fall quiet. High above, a few rooms are still lit.',
    ],
  },
];

export const examples = [
  { id: 'dusk', zh: '暮色航线', en: 'Dusk Passage', shots: dusk },
  { id: 'ridge', zh: '雪线之上', en: 'Above the snowline', shots: ridge },
  { id: 'city', zh: '城市夜曲', en: 'City nocturne', shots: city },
];

export const formats = [1080, 720].map(
  (height) =>
    ({
      id: `sample-${height}`,
      display_name: `${height}p`,
      plan: {
        height,
        width: (height * 16) / 9,
        fps_bucket: 'fps_30',
        dynamic_range: 'sdr',
        video_codec_family: 'h264',
        audio_codec_family: 'aac',
        audio_language: null,
        container_preference: 'mp4',
        compatibility_profile: 'balanced',
      },
    }) satisfies API.FormatResponse,
);

export function exampleInspection(
  id: string,
  title: string,
): API.InspectionResponse {
  return {
    id: 'sample',
    extractor_key: 'example.com',
    provider_media_id: id,
    title,
    duration_seconds: 12,
    media_kind: 'video',
    asset_count: 1,
    thumbnail_url: `/${id}.svg`,
    expires_at: '2099-01-01T00:00:00Z',
    source_origin: 'public_url',
    execution_mode: 'provider_runner',
    access_decision: 'downloadable',
    entitlement_state: 'public_free',
    identity_state: 'verified',
    protection_state: 'clear',
    rights_basis: 'public_access',
    restriction_reason: null,
    user_action: null,
    formats,
  };
}

export const downloadSteps = [
  { progress: 4, stage: 'revalidating' },
  { progress: 23, stage: 'downloading' },
  { progress: 52, stage: 'downloading' },
  { progress: 72, stage: 'remuxing' },
  { progress: 85, stage: 'verifying' },
  { progress: 97, stage: 'uploading' },
  { progress: 100, stage: null },
] satisfies Pick<API.DownloadResponse, 'progress' | 'stage'>[];

export function exampleJob(
  title: string,
  format: API.FormatResponse,
  step: number,
): API.DownloadResponse {
  const time = '2026-01-01T00:00:00Z';
  const complete = step === downloadSteps.length - 1;
  return {
    id: 'sample',
    inspection_id: 'sample',
    format_id: format.id,
    source_kind: 'remote_provider',
    source_label: 'example.com',
    status: complete ? 'succeeded' : 'running',
    ...downloadSteps[step],
    attempt: 1,
    version: step + 1,
    error_code: null,
    error_message: null,
    created_at: time,
    updated_at: time,
    finished_at: complete ? time : null,
    file_available: complete,
    title,
    extractor_key: null,
    duration_seconds: 12,
    media_kind: 'video',
    asset_count: 1,
    thumbnail_url: null,
    format: format.plan,
  };
}
