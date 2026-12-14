package main

import (
	"bufio"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/base64"
	"io"
	"math/big"
	"mime"
	"net"
	"net/mail"
	"strings"
	"testing"
	"time"
)

func testCertificate(t *testing.T) (tls.Certificate, *x509.CertPool) {
	key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	tpl := &x509.Certificate{SerialNumber: big.NewInt(1), Subject: pkix.Name{CommonName: "localhost"}, DNSNames: []string{"localhost"}, NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(time.Hour), IsCA: true, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageDigitalSignature | x509.KeyUsageCertSign, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}}
	der, err := x509.CreateCertificate(rand.Reader, tpl, tpl, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	cert, _ := x509.ParseCertificate(der)
	pool := x509.NewCertPool()
	pool.AddCert(cert)
	return tls.Certificate{Certificate: [][]byte{der}, PrivateKey: key}, pool
}

// A minimal SMTP submission server that requires TLS before AUTH.
func fakeSMTP(t *testing.T, implicit bool, cert tls.Certificate) (string, <-chan string) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { ln.Close() })
	got := make(chan string, 1)
	cfg := &tls.Config{Certificates: []tls.Certificate{cert}}
	go func() {
		conn, err := ln.Accept()
		if err != nil {
			return
		}
		defer conn.Close()
		secure := implicit
		if implicit {
			conn = tls.Server(conn, cfg)
		}
		r := bufio.NewReader(conn)
		say := func(s string) { conn.Write([]byte(s + "\r\n")) }
		say("220 test ESMTP")
		for {
			line, err := r.ReadString('\n')
			if err != nil {
				return
			}
			cmd := strings.TrimSpace(line)
			switch {
			case strings.HasPrefix(cmd, "EHLO"):
				if secure {
					say("250-test\r\n250 AUTH PLAIN LOGIN")
				} else {
					say("250-test\r\n250 STARTTLS")
				}
			case cmd == "STARTTLS":
				say("220 ready")
				conn = tls.Server(conn, cfg)
				r = bufio.NewReader(conn)
				secure = true
			case strings.HasPrefix(cmd, "AUTH PLAIN "):
				b, _ := base64.StdEncoding.DecodeString(strings.TrimPrefix(cmd, "AUTH PLAIN "))
				if !secure || string(b) != "\x00api_token\x00secret" {
					say("535 denied")
					continue
				}
				say("235 ok")
			case strings.HasPrefix(cmd, "MAIL FROM:<noreply@example.org>"), strings.HasPrefix(cmd, "RCPT TO:<user@example.net>"):
				say("250 ok")
			case cmd == "DATA":
				say("354 go")
				var data strings.Builder
				for {
					l, err := r.ReadString('\n')
					if err != nil || l == ".\r\n" {
						break
					}
					data.WriteString(l)
				}
				got <- data.String()
				say("250 queued")
			case cmd == "QUIT":
				say("221 bye")
				return
			default:
				say("500 unexpected " + cmd)
			}
		}
	}()
	return ln.Addr().String(), got
}

func TestSMTPMailer(t *testing.T) {
	cert, pool := testCertificate(t)
	for _, implicit := range []bool{true, false} {
		addr, got := fakeSMTP(t, implicit, cert)
		_, port, _ := net.SplitHostPort(addr)
		m, err := newSMTPMailer("localhost", "465", "api_token", "secret", "AnyPath <noreply@example.org>")
		if err != nil {
			t.Fatal(err)
		}
		m.port, m.implicit = port, implicit
		m.tls = &tls.Config{ServerName: "localhost", RootCAs: pool}
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		if err := m.Send(ctx, "user@example.net", "AnyPath 验证码：123456", "验证码：123456\n"); err != nil {
			t.Fatal(implicit, err)
		}
		cancel()
		raw := <-got
		msg, err := mail.ReadMessage(strings.NewReader(raw))
		if err != nil {
			t.Fatal(err)
		}
		subject, _ := new(mime.WordDecoder).DecodeHeader(msg.Header.Get("Subject"))
		rawBody, _ := io.ReadAll(msg.Body)
		body, _ := base64.StdEncoding.DecodeString(strings.ReplaceAll(strings.TrimSpace(string(rawBody)), "\r\n", ""))
		if subject != "AnyPath 验证码：123456" || string(body) != "验证码：123456\n" || !strings.Contains(msg.Header.Get("From"), "noreply@example.org") || !strings.HasSuffix(msg.Header.Get("Message-ID"), "@example.org>") {
			t.Fatal(implicit, subject, string(body))
		}
	}
	if err := (&smtpMailer{}).Send(context.Background(), "a@example.org\r\nBcc: x@example.org", "s", "b"); err == nil {
		t.Fatal("header injection accepted")
	}
	for _, port := range []string{"25", "2525"} {
		if _, err := newSMTPMailer("h", port, "u", "p", "noreply@example.org"); err == nil {
			t.Fatal("plaintext port accepted", port)
		}
	}
}
