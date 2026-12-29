using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;
namespace Roundtable;

// Only the official CLI creates and retires the sign-in image. Keep it out of WebView, state and logs.
internal static class ClientLogin
{
    static readonly Regex PngPath=new(@"(?i)([a-z]:[\\/][^\r\n""']+?\.png)\b");
    internal static async Task Open(Window owner,string executable,CancellationToken ct)
    {
        var image=new Image{Width=360,Height=360,Stretch=Stretch.Uniform};
        RenderOptions.SetBitmapScalingMode(image,BitmapScalingMode.NearestNeighbor);
        var caption=new TextBlock{HorizontalAlignment=HorizontalAlignment.Center,FontSize=16,
            Margin=new Thickness(0,14,0,6),Text="正在获取豆包官方二维码…",Foreground=Brushes.Black};
        var panel=new StackPanel{Margin=new Thickness(32),Children={image,caption}};
        var window=new Window{Owner=owner,Title="同桌 · 豆包扫码登录",SizeToContent=SizeToContent.WidthAndHeight,
            Background=Brushes.White,Content=panel,ResizeMode=ResizeMode.NoResize,ShowInTaskbar=false,
            WindowStartupLocation=WindowStartupLocation.CenterOwner};
        using var stop=CancellationTokenSource.CreateLinkedTokenSource(ct);
        stop.CancelAfter(TimeSpan.FromMinutes(6));
        var info=new ProcessStartInfo(executable)
        {
            WorkingDirectory=Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
            Arguments="login --qr=png",CreateNoWindow=true,UseShellExecute=false,
            RedirectStandardOutput=true,RedirectStandardError=true,StandardOutputEncoding=Encoding.UTF8,StandardErrorEncoding=Encoding.UTF8
        };
        using var process=Process.Start(info)??throw new UserError("无法启动豆包登录");
        using var cancel=stop.Token.Register(()=>{try{if(!process.HasExited)process.Kill();}catch{}});
        window.Closed+=(_,_)=>stop.Cancel();
        async Task ShowCode(StreamReader stream)
        {
            while(!stop.IsCancellationRequested&&await stream.ReadLineAsync(stop.Token) is string line)
            {
                var match=PngPath.Match(line);
                if(!match.Success)continue;
                var file=match.Groups[1].Value.Replace(@"\\",@"\");
                if(!File.Exists(file))continue;
                try
                {
                    var bmp=new BitmapImage();
                    bmp.BeginInit();
                    bmp.CacheOption=BitmapCacheOption.OnLoad;
                    bmp.UriSource=new Uri(file);
                    bmp.EndInit();
                    bmp.Freeze();
                    image.Source=bmp;
                    caption.Text="请用手机豆包扫码，并在手机上确认";
                }
                catch(IOException){caption.Text="二维码已过期，请重新登录";}
            }
        }
        window.Show();
        try
        {
            var output=ShowCode(process.StandardOutput);
            var error=ShowCode(process.StandardError);
            await process.WaitForExitAsync(stop.Token);
            await Task.WhenAll(output,error);
            if(process.ExitCode!=0)throw new UserError("登录未完成，请重新获取二维码");
        }
        catch(OperationCanceledException){throw new UserError("登录已取消或超时");}
        finally{image.Source=null;if(window.IsLoaded)window.Close();}
    }
}
