# NeuroFrame v2 구현 · 2026-09-06

목표: 명세 v0.2의 P0 집중 루프를 구현하고 neuroframe.jisong.dev 배포를 검증한다.
제약: 기존 Streamlit 보존, 약물 가중치 제거, 준비도/확률/신뢰도 분리, 원본 결과 보존.

- [x] 명세·기존 science engine·배포 도구 확인
- [ ] Next.js 앱, 공유 스키마·science·core·API client 작성
- [ ] 온보딩·수면·카페인·예측·타이머·설문·기록 구현
- [ ] Supabase Auth·RLS·원자적 세션 저장 구성
- [ ] 선택 반응검사·개인화·인사이트 구현
- [ ] 단위·통합·보안·모바일 검증
- [ ] Cloudflare 배포·도메인·실제 응답 확인

외부 의존: Supabase 프로젝트 접속 정보 확인 중. 미설정 상태는 기기 저장 모드로 명시한다.
