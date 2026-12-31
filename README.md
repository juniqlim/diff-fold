# diff-fold

에이전트가 고친 코드를 메서드 단위로 보는 읽기 전용 뷰어.

**웹에서:** 공개 GitHub 저장소라면 설치 없이 https://diff.juniq.im/juniqlim/diff-fold 처럼 주소에 저장소를 붙여 연다. 커밋과 올려 둔 설명을 볼 수 있다. 브라우저가 GitHub에서 직접 읽고, GitHub는 로그인 없는 조회를 시간당 60번으로 제한한다.

**로컬에서:** 커밋 안 한 변경까지 본다.

```bash
npm install --ignore-scripts
npm start -- /path/to/repo
```

왼쪽에서 변경된 파일을 고르면 오른쪽에 바뀐 메서드의 시그니처가 이전/이후로 나란히 나온다. 누르면 그 자리에서 코드가 펼쳐진다.
안 바뀐 메서드와 테스트, 메서드 밖의 변경(선언, import)은 접혀 있다.
에이전트가 설명을 달면 작업 전체 설명은 맨 위에 한 줄로 접혀 있고(누르면 펼쳐진다), 타입의 책임은 타입 이름 아래에, 메서드별 설명은 시그니처 아래에 보인다. 설명을 쓴 뒤 코드가 또 바뀌면 `Changed since this note`라고 나온다.
비교 기준은 커밋 안 한 변경(`Uncommitted changes`) 또는 고른 커밋부터 지금까지(`Since` 아래의 커밋)다. 설명은 쓸 때와 같은 곳에서부터 비교할 때만 보인다.
설명을 단 작업은 당시 코드와 함께 쌓여, 커밋이 쌓인 뒤에도 `Explained work`에서 골라 그대로 볼 수 있다.
구조는 Rust, JavaScript, TypeScript, Java, Kotlin, Python을 지원하고, 다른 파일은 파일 전체의 변경으로 보여준다.

파일 하나를 통째로 읽으려면 주소 뒤에 `/?base=read:src/app.rs`를 붙인다. 바뀐 것과 상관없이 메서드가 접힌 채로 나온다.
마크다운(`/?base=read:README.md`)은 제목별로 접히고, 펼치면 서식을 입혀 보여준다. 비교할 때는 제목별로 나눠 원문을 보여준다.

고칠 곳을 에이전트에 알리려면 줄이나 메서드에 마우스를 올려 복사 버튼을 누른다. `git.js:42 openRepo::from`처럼 위치가 복사된다. Shift를 누르고 다른 줄의 버튼을 누르면 범위가 복사된다.

## 에이전트와 함께 쓰기

[`diff-fold` 스킬](skills/diff-fold/SKILL.md)을 연결하면 작업이 끝난 뒤 "diff-fold로 보여줘"라고 시킬 수 있다.

```bash
ln -s "$PWD/skills/diff-fold" ~/.claude/skills/diff-fold
```

설명은 대상 저장소의 `.git/diff-fold.json`에, 당시 코드는 `refs/diff-fold/`에 저장된다. 변경이나 커밋에 섞이지 않고, 보통의 `git push`로는 올라가지 않는다.

설명을 나누려면 따로 올리고 받는다. 코드는 올리지 않고, 이미 푸시한 커밋의 번호와 설명만 올린다.

```bash
node note.js share /path/to/repo all  # origin에 올린다
node note.js fetch /path/to/repo      # origin에서 받는다
```

이 저장소도 커밋마다 설명을 달아 두었다. [웹에서 보기](https://diff.juniq.im/juniqlim/diff-fold)
