package main

import (
	"anypath/internal/config"
	"anypath/internal/language"
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/url"
	"os"
	"strings"
	"text/tabwriter"
	"time"

	"golang.org/x/term"
)

const usage = `用法：
  anypath-server                       启动服务
  anypath-server account add <邮箱>     添加账号，密码从终端或标准输入读取
  anypath-server account reset <邮箱>   重置密码，使已有会话和设备失效
  anypath-server account list          列出账号
  anypath-server account remove <邮箱>  删除账号及其设备
  anypath-server check                 检查配置、控制面、中继和发信
`

// command runs a maintenance subcommand with the server configuration and
// returns the exit status.
func command(args []string, in io.Reader, out, errs io.Writer) int {
	return runCommand(args, in, out, errs, func() (*accounts, error) {
		db := config.Get("ACCOUNTS_DATABASE", "")
		if db == "" {
			return nil, errors.New("ACCOUNTS_DATABASE is required")
		}
		m, _, err := meshSettings()
		if err != nil {
			return nil, err
		}
		return openAccounts(db, m)
	})
}

func runCommand(args []string, in io.Reader, out, errs io.Writer, open func() (*accounts, error)) int {
	var email string
	switch {
	case len(args) == 1 && args[0] == "check":
		return check(out)
	case len(args) == 2 && args[0] == "account" && args[1] == "list":
	case len(args) == 3 && args[0] == "account" && (args[1] == "add" || args[1] == "reset" || args[1] == "remove"):
		email = args[2]
	default:
		language.Fprint(errs, usage)
		return 2
	}
	s, err := open()
	if err != nil {
		fmt.Fprintln(errs, language.Say(err.Error()))
		return 1
	}
	defer s.db.Close()
	switch args[1] {
	case "list":
		err = s.listAccounts(out)
	case "add":
		var password string
		if password, err = readPassword(in, errs); err == nil {
			err = s.addAccount(email, password)
		}
	case "reset":
		var password string
		if password, err = readPassword(in, errs); err == nil {
			err = s.resetAccount(email, password)
		}
	case "remove":
		err = s.removeAccount(email)
	}
	if err != nil {
		fmt.Fprintln(errs, language.Say(err.Error()))
		return 1
	}
	return 0
}

// readPassword prompts twice on a terminal, otherwise reads one line.
func readPassword(in io.Reader, errs io.Writer) (string, error) {
	if f, ok := in.(*os.File); ok && term.IsTerminal(int(f.Fd())) {
		language.Fprint(errs, "密码：")
		a, err := term.ReadPassword(int(f.Fd()))
		fmt.Fprintln(errs)
		if err != nil {
			return "", err
		}
		language.Fprint(errs, "再次输入：")
		b, err := term.ReadPassword(int(f.Fd()))
		fmt.Fprintln(errs)
		if err != nil {
			return "", err
		}
		if string(a) != string(b) {
			return "", errors.New("两次输入的密码不一致")
		}
		return string(a), nil
	}
	line, err := bufio.NewReader(in).ReadString('\n')
	if err != nil && line == "" {
		return "", errors.New("请从标准输入提供密码")
	}
	return strings.TrimRight(line, "\r\n"), nil
}

func (s *accounts) accountID(email string) (string, string, error) {
	e, ok := normalizeEmail(email)
	if !ok {
		return "", "", errors.New("邮箱地址无效")
	}
	id, _, exists := s.accountByEmail(e)
	if !exists {
		return "", "", errors.New("账号不存在")
	}
	return id, e, nil
}

// resetAccount sets a new password and signs the account out everywhere.
func (s *accounts) resetAccount(email, password string) error {
	if !validPassword(password) {
		return errors.New("密码需为 8 至 128 个字符")
	}
	id, _, err := s.accountID(email)
	if err != nil {
		return err
	}
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	_, err = tx.Exec("UPDATE accounts SET password=$1 WHERE id=$2", hashPassword(password), id)
	for _, q := range []string{"DELETE FROM sessions WHERE account=$1", "DELETE FROM devices WHERE account=$1"} {
		if err == nil {
			_, err = tx.Exec(q, id)
		}
	}
	if err != nil {
		tx.Rollback()
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	return s.removeNodes(id)
}

func (s *accounts) removeAccount(email string) error {
	id, e, err := s.accountID(email)
	if err != nil {
		return err
	}
	if err := s.deleteAccountData(id, e); err != nil {
		return err
	}
	return s.removeNodes(id)
}

func (s *accounts) listAccounts(out io.Writer) error {
	rows, err := s.db.Query("SELECT email, created, (SELECT count(*) FROM devices WHERE devices.account=accounts.id) FROM accounts ORDER BY created, email")
	if err != nil {
		return err
	}
	defer rows.Close()
	w := tabwriter.NewWriter(out, 0, 4, 2, ' ', 0)
	language.Fprintln(w, "邮箱\t创建时间\t设备")
	for rows.Next() {
		var email string
		var created int64
		var devices int
		if err := rows.Scan(&email, &created, &devices); err != nil {
			return err
		}
		fmt.Fprintf(w, "%s\t%s\t%d\n", email, time.Unix(created, 0).Format("2006-01-02"), devices)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	return w.Flush()
}

// check reports whether the space is ready to serve: configuration, mail,
// control plane and relays. Whether the server is reachable from the
// internet is up to the administrator; the ports are listed.
func check(out io.Writer) int {
	failed := false
	ok := func(format string, a ...any) { fmt.Fprintln(out, "✓ "+language.T(format, a...)) }
	note := func(format string, a ...any) { fmt.Fprintln(out, "· "+language.T(format, a...)) }
	bad := func(format string, a ...any) { failed = true; fmt.Fprintln(out, "✗ "+language.T(format, a...)) }
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	cfg, err := serverSettings()
	if err != nil {
		bad("配置：%v", err)
		return 1
	}
	ok("空间名称：%s", cfg.Name)
	if m, isSMTP := cfg.Mail.(*smtpMailer); isSMTP {
		addr := net.JoinHostPort(m.host, m.port)
		if c, err := (&net.Dialer{}).DialContext(ctx, "tcp", addr); err != nil {
			bad("发信服务器 %s 无法连接：%v", addr, err)
		} else {
			c.Close()
			ok("发信服务器 %s 可连接；注册%s", addr, map[bool]string{true: "开放", false: "关闭"}[cfg.Register])
		}
	} else {
		note("未配置发信：注册和找回密码关闭，用 account 命令管理账号")
	}

	control, public, err := meshSettings()
	switch {
	case err != nil:
		bad("设备组网未启用：%v", err)
	case control == nil:
		note("未配置设备组网：设备之间经服务器转发")
	default:
		u, _ := url.Parse(public)
		if _, err := net.DefaultResolver.LookupHost(ctx, u.Hostname()); err != nil {
			bad("控制面地址 %s 无法解析：%v", public, err)
		}
		if h, isHeadscale := control.(*headscale); isHeadscale {
			if _, err := h.user(ctx, "check", false); err != nil {
				bad("控制面 API 不可用：%v", err)
			} else {
				ok("设备组网：控制面 %s", public)
			}
		}
	}

	relays := config.Tables("relays")
	if _, err := derpMap(relays); err != nil {
		bad("中继配置：%v", err)
	} else {
		for _, r := range relays {
			host, _ := r["host"].(string)
			if _, err := net.DefaultResolver.LookupHost(ctx, host); err != nil {
				bad("中继 %v：%s 无法解析：%v", r["region"], host, err)
			} else {
				ok("中继 %v：%s", r["region"], host)
			}
		}
		if len(relays) > 0 && config.Get("DERP_MAP_FILE", "") == "" {
			bad("配置了中继但未设置 DERP_MAP_FILE")
		}
		if len(relays) == 0 && control != nil {
			note("未配置中继：使用空间服务器自带的中继")
		}
	}
	note("需要从公网直接访问：443/TCP（登录、控制面、服务器转发、自带中继），3478/UDP（STUN）")
	if failed {
		return 1
	}
	return 0
}
