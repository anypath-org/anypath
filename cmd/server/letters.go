package main

import (
	"fmt"
	"time"
)

// Letters are written in Chinese, or in English when the browser or device
// that caused them asks for another language. They are signed with the
// configured space name; the official space sets it to "AnyPath 官方空间"
// (docs/decisions/0012-space-boundary.md).
func (s *accounts) signature() string { return "\n\n" + s.name + "\n" }

func (s *accounts) codeMail(english bool, purpose, code string) (subject, text string) {
	if english {
		action := map[string]string{
			"register": "You are creating an account on " + s.name + ".",
			"reset":    "You are resetting your password on " + s.name + ".",
			"delete":   "You are deleting your account on " + s.name + ". The account and its data in the space will be deleted and cannot be restored.",
		}[purpose]
		return "AnyPath code: " + code, action + "\n\nCode: " + code + "\n\nThe code is valid for 10 minutes. If this was not you, ignore this email." + s.signature()
	}
	action := map[string]string{
		"register": "你正在注册" + s.name + "。",
		"reset":    "你正在重置" + s.name + "的账号密码。",
		"delete":   "你正在注销" + s.name + "的账号。注销后账号和空间数据将被删除，无法恢复。",
	}[purpose]
	return "AnyPath 验证码：" + code, action + "\n\n验证码：" + code + "\n\n验证码 10 分钟内有效。如果不是你本人操作，请忽略这封邮件。" + s.signature()
}

func (s *accounts) registeredNotice(english bool) (subject, text string) {
	if english {
		return "AnyPath registration", "Someone tried to create an account on " + s.name + " with this email address, but it is already registered.\n\nIf this was you, sign in instead; if you forgot your password, choose “Forgot password” on the sign-in page. If this was not you, ignore this email." + s.signature()
	}
	return "AnyPath 注册提醒", "有人尝试用这个邮箱注册" + s.name + "，但该邮箱已注册。\n\n如果是你本人操作，请直接登录；忘记密码可在登录页选择“忘记密码”。如果不是你本人操作，请忽略这封邮件。" + s.signature()
}

// deviceLetter tells that a device joined; ip is set when a browser
// approved it.
func (s *accounts) deviceLetter(english bool, name, platform, ip string, now time.Time) (subject, text string) {
	at := now.UTC().Format("2006-01-02 15:04 UTC")
	if english {
		via := ""
		if ip != "" {
			via = "\nSigned in by: browser approval\nIP address: " + ip
		}
		return "New device on your AnyPath account", fmt.Sprintf("Your AnyPath account was signed in on a new device:\n\nDevice: %s\nPlatform: %s\nTime: %s%s\n\nIf this was not you, sign in to AnyPath now, remove the device under Settings → My devices and change your password. Changing the password signs all devices out.", name, platform, at, via) + s.signature()
	}
	via := ""
	if ip != "" {
		via = "\n登录方式：浏览器授权\n申请 IP：" + ip
	}
	return "AnyPath 新设备登录提醒", fmt.Sprintf("你的 AnyPath 账号在一台新设备上登录：\n\n设备名称：%s\n平台：%s\n时间：%s%s\n\n如果不是你本人操作，请立即登录 AnyPath，在「设置 → 我的设备」中移除该设备并修改密码。修改密码后所有设备都需要重新登录。", name, platform, at, via) + s.signature()
}
