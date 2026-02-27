# Voice Cloning Fairy-Tale Reader

Qwen3-TTS 기반 음성 복제 동화 읽어주기 서비스입니다.
사용자의 목소리를 등록하면, 해당 목소리로 동화를 읽어줍니다.

## 주요 기능

- **음성 등록** — 마이크로 목소리를 녹음하여 Voice Clone 프롬프트 생성
- **실시간 스트리밍** — WebSocket으로 문장 단위 TTS 오디오 스트리밍
- **배치 생성** — 여러 동화를 한번에 생성 후 WAV 다운로드
- **동화 4편 내장** — 한국어 창작 동화 (총 156문장)

## 기술 스택

| 구성 | 기술 |
|------|------|
| 모델 | [Qwen3-TTS-12Hz-1.7B-Base](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-Base) |
| 추론 | qwen-tts (네이티브 GPU 배치 추론) |
| 백엔드 | FastAPI + Uvicorn |
| 프론트엔드 | Vanilla JS SPA |
| 배포 | Docker + NVIDIA Container Toolkit |

## 사전 요구사항

- **Docker** & **Docker Compose** v2+
- **NVIDIA GPU** (VRAM 24GB 이상 권장, L4/A100 등)
- **NVIDIA Container Toolkit** ([설치 가이드](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/latest/install-guide.html))
- **SSL 인증서** (HTTPS용)

### NVIDIA Container Toolkit 설치 (Ubuntu)

```bash
# 저장소 추가
curl -fsSL https://nvidia.github.io/libnvidia-container/gpgkey \
  | sudo gpg --dearmor -o /usr/share/keyrings/nvidia-container-toolkit-keyring.gpg

curl -s -L https://nvidia.github.io/libnvidia-container/stable/deb/nvidia-container-toolkit.list \
  | sed 's#deb https://#deb [signed-by=/usr/share/keyrings/nvidia-container-toolkit-keyring.gpg] https://#g' \
  | sudo tee /etc/apt/sources.list.d/nvidia-container-toolkit.list

# 설치
sudo apt-get update && sudo apt-get install -y nvidia-container-toolkit

# Docker 런타임 설정
sudo nvidia-ctk runtime configure --runtime=docker
sudo systemctl restart docker
```

## 빠른 시작 (Docker)

### 1. 저장소 클론

```bash
git clone https://github.com/DAV-catsfather/text-to-voice.git
cd text-to-voice
```

### 2. SSL 인증서 준비

Nginx가 HTTPS(443)로 서비스하므로 SSL 인증서가 필요합니다.

**자체 서명 인증서 (개발/테스트용):**

```bash
mkdir -p ssl
openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
  -keyout ssl/key.pem -out ssl/cert.pem \
  -subj "/CN=localhost"
```

**Let's Encrypt 등 실제 인증서:**

```bash
mkdir -p ssl
cp /path/to/your/fullchain.pem ssl/cert.pem
cp /path/to/your/privkey.pem ssl/key.pem
```

### 3. Docker 빌드 & 실행

```bash
docker compose up --build
```

첫 실행 시 HuggingFace에서 모델(~3GB)을 자동 다운로드합니다.
이후 실행에서는 Docker 볼륨에 캐시되어 바로 시작됩니다.

### 4. 접속

```
https://localhost
```

> 자체 서명 인증서 사용 시 브라우저에서 보안 경고가 나타납니다.
> "고급 > 안전하지 않음으로 이동"을 클릭하세요.

## 환경 변수

| 변수 | 기본값 | 설명 |
|------|--------|------|
| `TTS_BATCH_SIZE` | `4` | GPU 배치 추론 크기. VRAM에 따라 조절 |
| `PYTORCH_CUDA_ALLOC_CONF` | — | `expandable_segments:True` 설정 시 메모리 최적화 |

`docker-compose.yml`에서 수정:

```yaml
environment:
  - TTS_BATCH_SIZE=20        # L4 기준. VRAM 충분하면 늘려서 속도 향상
  - PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True
```

## 프로젝트 구조

```
.
├── Dockerfile              # CUDA 12.4 기반 컨테이너 이미지
├── docker-compose.yml      # GPU + Nginx + App 서비스 정의
├── nginx.conf              # HTTPS + WebSocket 리버스 프록시
├── requirements.txt        # Python 의존성
├── app/
│   ├── main.py             # FastAPI 앱 엔트리포인트
│   ├── config.py           # 설정 (모델, 경로, 배치 크기)
│   ├── model.py            # qwen-tts 모델 로딩 & 추론
│   ├── sentence.py         # 한국어 문장 분리기
│   ├── story.py            # 동화 마크다운 파서
│   ├── schemas.py          # Pydantic 스키마
│   └── routers/
│       ├── voices.py       # 음성 등록/목록/삭제 API
│       ├── stories.py      # 동화 목록/상세 API
│       ├── batch.py        # 배치 생성 + SSE 진행률
│       └── ws.py           # WebSocket 실시간 스트리밍
├── static/
│   ├── index.html          # SPA 메인 페이지
│   ├── app.js              # 프론트엔드 로직
│   └── style.css           # 스타일시트
└── story/
    ├── story1.md           # 세상에서 가장 조용한 노래
    ├── story2.md           # 꿈을 깁는 아이와 무채색 마을
    ├── story3.md           # 꼬마 구름 뭉치의 두려운 여행
    └── story4.md           # 외로움쟁이 허수아비와 아기 참새
```

## API 엔드포인트

| Method | Path | 설명 |
|--------|------|------|
| `GET` | `/` | 웹 UI (SPA) |
| `POST` | `/api/voices` | 음성 등록 (multipart: audio + ref_text) |
| `GET` | `/api/voices` | 등록된 음성 목록 |
| `DELETE` | `/api/voices/{voice_id}` | 음성 삭제 |
| `GET` | `/api/stories` | 동화 목록 |
| `GET` | `/api/stories/{story_id}` | 동화 상세 (문장 분리 포함) |
| `POST` | `/api/batch/narrate` | 배치 생성 시작 |
| `GET` | `/api/batch/{batch_id}/progress` | 배치 진행률 (SSE) |
| `GET` | `/api/batch/{batch_id}/files/{story_id}.wav` | 생성된 WAV 다운로드 |
| `WS` | `/ws/narrate` | 실시간 오디오 스트리밍 |

## GPU 요구사항 참고

| GPU | VRAM | 권장 batch_size | 비고 |
|-----|------|-----------------|------|
| L4 | 24GB | 20 | 현재 운영 환경 |
| A100 | 40GB | 20~40 | 안정적 대량 배치 |
| T4 | 16GB | 1~4 | 제한적, 느림 |

## HTTP 없이 사용하기 (개발용)

Nginx를 빼고 앱만 실행하려면:

```bash
docker compose up app
```

이 경우 `http://localhost:8000`으로 직접 접속합니다.
(SSL 인증서 없이도 동작하지만 마이크 녹음은 HTTPS에서만 가능합니다)

## 라이선스

MIT
