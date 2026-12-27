package language

import (
	"errors"
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
)

// Every Chinese text the commands print has English, and nothing else is
// in the list.
func TestTexts(t *testing.T) {
	used := map[string]bool{}
	// What the space answers a device that signs in.
	for _, s := range []string{"邮箱或密码错误", "设备名称或平台无效", "设备数量已达上限，请先在「我的设备」中移除不用的设备", "请稍后再试", "服务暂时不可用", "服务繁忙，请稍后再试", "请求过于频繁，请 %d 秒后再试"} {
		used[s] = true
	}
	var files []string
	for _, p := range []string{"../../cmd/agent/*.go", "../../cmd/server/commands.go", "../../cmd/server/relays.go", "../../internal/plugins/*.go", "../../internal/mesh/*.go"} {
		found, _ := filepath.Glob(p)
		files = append(files, found...)
	}
	for _, s := range []string{"%s 所属的单管理员与多工作空间模式已移除，请改用账号模式，迁移方法见 docs/platform.md#从旧模式迁移", "设备组网未启用：%v", "邮箱地址无效", "密码需为 8 至 128 个字符", "该邮箱已注册"} {
		src, _ := os.ReadFile("../../cmd/server/accounts.go")
		if !strings.Contains(string(src), s) {
			t.Error("no longer in accounts.go:", s)
		}
		used[s] = true
	}
	// Joins that are chosen by language in the code.
	skip := []string{"，"}
	for _, name := range files {
		if strings.HasSuffix(name, "_test.go") {
			continue
		}
		f, err := parser.ParseFile(token.NewFileSet(), name, nil, 0)
		if err != nil {
			t.Fatal(err)
		}
		ast.Inspect(f, func(n ast.Node) bool {
			switch n := n.(type) {
			case *ast.ImportSpec:
				return false
			case *ast.BinaryExpr:
				// "text" + x + "text" is one sentence with a value in it.
				if s, ok := joined(n); ok && chinese.MatchString(s) {
					if texts[s] == "" {
						t.Errorf("%s: no English: %q", name, s)
					}
					used[s] = true
					return false
				}
			case *ast.BasicLit:
				s, err := strconv.Unquote(n.Value)
				if n.Kind != token.STRING || err != nil || !chinese.MatchString(s) || slices.Contains(skip, s) {
					return true
				}
				if texts[s] == "" {
					t.Errorf("%s: no English: %q", name, s)
				}
				used[s] = true
			}
			return true
		})
	}
	for zh, en := range texts {
		if !used[zh] {
			t.Errorf("not used: %q", zh)
		}
		if chinese.MatchString(en) || !slices.Equal(verb.FindAllString(zh, -1), verb.FindAllString(en, -1)) {
			t.Errorf("%q does not fit %q", en, zh)
		}
		if strings.HasSuffix(zh, "\n") != strings.HasSuffix(en, "\n") {
			t.Errorf("line end of %q", en)
		}
	}
}

func joined(e ast.Expr) (string, bool) {
	switch e := e.(type) {
	case *ast.BasicLit:
		s, err := strconv.Unquote(e.Value)
		return s, err == nil && e.Kind == token.STRING
	case *ast.BinaryExpr:
		if e.Op != token.ADD {
			return "", false
		}
		a, okA := joined(e.X)
		b, okB := joined(e.Y)
		if !okA {
			a = "%s"
		}
		if !okB {
			b = "%s"
		}
		return a + b, okA || okB
	}
	return "", false
}

func TestTranslate(t *testing.T) {
	for zh, want := range map[string]string{
		"插件未运行": "The plugin is not running",
		"无法下载插件程序：插件未运行":    "Could not download the plugin program: The plugin is not running",
		"无法下载插件包：HTTP 404":  "Could not download the plugin: HTTP 404",
		"没有对照的句子":           "没有对照的句子",
		"dial tcp: refused": "dial tcp: refused",
	} {
		if got := translate(zh); got != want {
			t.Errorf("%q: %q", zh, got)
		}
	}
	if got := in(true, "无法启动插件程序：%w", errors.New("插件程序未安装")); got != "Could not start the plugin program: The plugin program is not installed" && !strings.Contains(got, "not installed") {
		t.Error(got)
	}
	if got := in(true, "插件 %s：%v，%v 后重试", "文件", errors.New("插件程序已退出"), 5); got != "Plugin 文件: The plugin program has exited; trying again in 5" {
		t.Error(got)
	}
	if got := in(false, "设备 %s 已启动，原生插件 %d 个，设备程序 %s", "a", 1, "b"); got != "设备 a 已启动，原生插件 1 个，设备程序 b" {
		t.Error(got)
	}
}

func TestLanguage(t *testing.T) {
	for header, english := range map[string]bool{
		"": false, "zh-CN,zh;q=0.9,en;q=0.8": false, "en-US,en;q=0.9,zh;q=0.8": true,
		"en;q=0.5, zh-TW": false, "fr": true, "*": false,
	} {
		if Accepts(header) != english {
			t.Error("Accept-Language", header)
		}
	}
	env := func(m map[string]string) func(string) string { return func(k string) string { return m[k] } }
	for _, c := range []struct {
		env     map[string]string
		english bool
	}{
		{nil, false},
		{map[string]string{"LANG": "zh_CN.UTF-8"}, false},
		{map[string]string{"LANG": "C.UTF-8"}, false},
		{map[string]string{"LANG": "en_US.UTF-8"}, true},
		{map[string]string{"LANG": "en_US.UTF-8", "LC_ALL": "zh_CN.UTF-8"}, false},
		{map[string]string{"LANG": "zh_CN.UTF-8", "LC_MESSAGES": "en_GB.UTF-8"}, true},
	} {
		if fromEnv(env(c.env)) != c.english {
			t.Error(c.env)
		}
	}
}
