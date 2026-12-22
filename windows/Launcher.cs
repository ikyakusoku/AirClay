using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace AirClay {
    // Only serve assets that were compiled into this application. No file system,
    // uploads, credentials, CORS, network adapters or HTTP.sys reservations.
    sealed class Studio : IDisposable {
        readonly Dictionary<string, byte[]> files = new Dictionary<string,byte[]>(StringComparer.Ordinal);
        readonly TcpListener listener;
        readonly SemaphoreSlim slots = new SemaphoreSlim(16);
        readonly string authority;
        public readonly string Address;
        public static readonly string Version = Application.ProductVersion;

        public Studio(int port) {
            authority = "127.0.0.1:" + port;
            Address = "http://" + authority + "/";
            listener = new TcpListener(IPAddress.Loopback, port);
            listener.ExclusiveAddressUse = true;
        }
        public void Start() {
            listener.Start(32);
            using (Stream data = Assembly.GetExecutingAssembly().GetManifestResourceStream("studio.zip"))
            using (var archive = new ZipArchive(data, ZipArchiveMode.Read)) {
                foreach (ZipArchiveEntry entry in archive.Entries) {
                    if (entry.Name.Length == 0) continue;
                    using (var stream = entry.Open())
                    using (var buffer = new MemoryStream((int)entry.Length)) {
                        stream.CopyTo(buffer);
                        files.Add("/" + entry.FullName, buffer.ToArray());
                    }
                }
            }
            files.Add("/", files["/index.html"]);
            var thread = new Thread(Accept) { IsBackground = true };
            thread.Start();
        }
        void Accept() {
            while (true) {
                TcpClient client;
                try { client = listener.AcceptTcpClient(); }
                catch (SocketException) { return; }
                catch (ObjectDisposedException) { return; }
                if (!slots.Wait(0)) { client.Close(); continue; }
                ThreadPool.QueueUserWorkItem(Handle, client);
            }
        }
        static string TypeOf(string path) {
            switch (Path.GetExtension(path)) {
                case ".html": return "text/html; charset=utf-8";
                case ".txt": return "text/plain; charset=utf-8";
                case ".js": return "text/javascript; charset=utf-8";
                case ".css": return "text/css; charset=utf-8";
                case ".svg": return "image/svg+xml";
                case ".woff2": return "font/woff2";
                case ".wasm": return "application/wasm";
                default: return "application/octet-stream";
            }
        }
        void Handle(object state) {
            try {
                using (var client = (TcpClient)state) {
                    client.ReceiveTimeout = 3000;
                    client.SendTimeout = 10000;
                    using (var stream = client.GetStream()) {
                        byte[] bytes = new byte[16384];
                        int n = 0;
                        var deadline = Stopwatch.StartNew();
                        while (true) {
                            if (n == bytes.Length || deadline.ElapsedMilliseconds > 4000) return;
                            int count = stream.Read(bytes,n,bytes.Length-n);
                            if (count == 0) return;
                            n += count;
                            if (n >= 4 && bytes[n-4] == 13 && bytes[n-3] == 10 && bytes[n-2] == 13 && bytes[n-1] == 10) break;
                        }
                        string[] lines = Encoding.ASCII.GetString(bytes,0,n).Split(new[]{"\r\n"},StringSplitOptions.None);
                        string[] request = lines[0].Split(' ');
                        if (request.Length != 3) return;
                        string host = null;
                        foreach (string line in lines) {
                            if (!line.StartsWith("Host:",StringComparison.OrdinalIgnoreCase)) continue;
                            if (host != null) return;
                            host = line.Substring(5).Trim();
                        }
                        string path = request[1].Split('?')[0];
                        byte[] body = null;
                        string result = "200 OK";
                        if (host != authority) result = "403 Forbidden";
                        else if (request[0] != "GET" && request[0] != "HEAD") result = "405 Method Not Allowed";
                        else if (!files.TryGetValue(path,out body)) result = "404 Not Found";
                        string headers = "HTTP/1.1 " + result + "\r\nConnection: close\r\nCache-Control: no-cache\r\n" +
                            "X-AirClay: studio\r\nX-AirClay-Version: " + Version + "\r\n" +
                            "Permissions-Policy: camera=(self), microphone=()\r\nX-Content-Type-Options: nosniff\r\n" +
                            "Content-Security-Policy: default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' data: blob:; object-src 'none'; frame-ancestors 'none'\r\n" +
                            "Content-Type: " + TypeOf(body==null ? "" : path=="/" ? "index.html" : path) + "\r\n" +
                            "Content-Length: " + (body==null ? 0 : body.Length) + "\r\n\r\n";
                        byte[] header = Encoding.ASCII.GetBytes(headers);
                        stream.Write(header,0,header.Length);
                        if (body != null && request[0]=="GET") stream.Write(body,0,body.Length);
                    }
                }
            } catch (IOException) { /* Client closed the tab or timed out. */ }
              catch (SocketException) { }
              catch (ObjectDisposedException) { }
              catch (InvalidOperationException) { }
              finally { slots.Release(); }
        }
        public bool AlreadyRunning() {
            try {
                var request = (HttpWebRequest)WebRequest.Create(Address);
                request.Proxy = null; request.Timeout = 2200; request.Method = "GET";
                request.AllowAutoRedirect = false;
                using (var res = (HttpWebResponse)request.GetResponse())
                using (var reader = new StreamReader(res.GetResponseStream())) {
                    if (res.Headers["X-AirClay"] != "studio") return false;
                    var prefix = new char[2048];
                    return new string(prefix,0,reader.ReadBlock(prefix,0,prefix.Length)).Contains("name=\"airclay-version\" content=\"" + Version + "\"");
                }
            } catch (WebException) { return false; }
        }
        public void Dispose() { listener.Stop(); }
    }

    sealed class Launcher : Form {
        static Color Clay = Color.FromArgb(191,82,45);
        static Color Ink = Color.FromArgb(49,44,39);
        static Color Paper = Color.FromArgb(251,249,244);
        static Color Muted = Color.FromArgb(103,96,86);

        Label TextAt(string text, int x, int y, int width, int height, float size, Color color, bool bold) {
            var label = new Label {Text=text, Location=new Point(x,y), Size=new Size(width,height),
                Font=new Font("Microsoft YaHei UI",size,bold ? FontStyle.Bold : FontStyle.Regular),
                TextAlign=ContentAlignment.MiddleLeft, ForeColor=color};
            Controls.Add(label); return label;
        }
        Button ActionAt(string text,int x,int width,Color background,Color color,EventHandler action) {
            var b = new Button {Text=text, Location=new Point(x,188), Size=new Size(width,41),
                BackColor=background, ForeColor=color, FlatStyle=FlatStyle.Flat, Cursor=Cursors.Hand,
                UseVisualStyleBackColor=false};
            b.FlatAppearance.BorderSize=0;
            b.Click += action; Controls.Add(b); return b;
        }
        public Launcher(Studio studio) {
            SuspendLayout();
            Text="AirClay  ·  启动器";
            AutoScaleMode=AutoScaleMode.None;
            FormBorderStyle=FormBorderStyle.FixedSingle;
            StartPosition=FormStartPosition.CenterScreen;
            MaximizeBox=false;
            ClientSize=new Size(445,256);
            BackColor=Paper;
            Font=new Font("Microsoft YaHei UI",10);
            Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            Controls.Add(new PictureBox {Image=new Icon(Icon,48,48).ToBitmap(),
                Location=new Point(23,23),Size=new Size(46,46),SizeMode=PictureBoxSizeMode.Zoom});
            TextAt("AirClay",76,17,170,40,20,Ink,true);
            TextAt("手势雕塑工作台   v"+Studio.Version,79,55,300,20,9,Muted,false);
            TextAt("●  本机运行中",321,28,110,30,9,Color.FromArgb(56,113,86),false);
            TextAt(studio.Address,24,90,397,30,12,Ink,true);
            TextAt("工作台会在浏览器中打开。使用时请保留此窗口。\n完成后先保存作品，再退出启动器。",25,123,397,48,9.5f,Muted,false);
            AcceptButton = ActionAt("打开工作台",26,154,Clay,Color.White,delegate { Open(studio.Address); });
            ActionAt("复制地址",190,111,Color.FromArgb(237,232,224),Ink,delegate {
                try { Clipboard.SetText(studio.Address); }
                catch (System.Runtime.InteropServices.ExternalException) { MessageBox.Show(studio.Address,Text); }
            });
            ActionAt("停止并退出",311,108,Paper,Ink,delegate { Close(); });
            using (var graphics = CreateGraphics()) {
                Scale(new SizeF(graphics.DpiX/96f,graphics.DpiY/96f));
            }
            ResumeLayout(true);
            Shown += delegate { Open(studio.Address); };
        }
        static void Open(string url) {
            try { Process.Start(new ProcessStartInfo(url) { UseShellExecute=true }); }
            catch (Exception) { MessageBox.Show("请在浏览器中打开 "+url,"AirClay"); }
        }
        [STAThread]
        static int Main(string[] args) {
            bool headless = args.Length==2 && args[0]=="--serve";
            int port = 4188;
            if (headless && (!Int32.TryParse(args[1],out port) || port<1024 || port>65535)) return 2;
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            try {
                using (var studio = new Studio(port)) {
                    try { studio.Start(); }
                    catch (SocketException) {
                        if (headless) return 3;
                        if (!studio.AlreadyRunning())
                            throw new IOException("本机端口 4188 已被占用。请先退出旧版 AirClay 或占用该端口的程序，再重新启动。");
                        Open(studio.Address); return 0;
                    }
                    if (headless) { Thread.Sleep(Timeout.Infinite); }
                    else using (var form = new Launcher(studio)) { Application.Run(form); }
                }
                return 0;
            } catch (Exception error) {
                if (!headless) MessageBox.Show(error.Message,"AirClay 启动失败",MessageBoxButtons.OK,MessageBoxIcon.Error);
                return 1;
            }
        }
    }
}
