# diff-lens

에이전트가 고친 코드를 메서드 단위로 보는 읽기 전용 뷰어.

```bash
npm install --ignore-scripts
npm start -- /path/to/repo
```

왼쪽부터 변경된 파일, 클래스와 메서드, 고른 메서드의 이전/이후가 나온다. 안 바뀐 메서드와 테스트는 접혀 있다.
비교 기준은 커밋 안 한 변경(`Uncommitted changes`) 또는 고른 커밋부터 지금까지(`Since …`)다.
구조는 Rust만 지원하고, 다른 파일은 파일 전체의 변경으로 보여준다.
