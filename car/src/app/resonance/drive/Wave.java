package app.resonance.drive;

import java.io.*;
import java.nio.*;
import java.nio.channels.FileChannel;

// A read-only view of the original PCM bytes. Never rewrites or extracts a track.
final class Wave {
    private final FileChannel file;
    final int rate,align,bits,channels;
    final long data,frames;
    private final byte[] format;

    static ByteBuffer little(int n){return ByteBuffer.allocate(n).order(ByteOrder.LITTLE_ENDIAN);}
    private ByteBuffer read(long offset,int n)throws IOException{
        ByteBuffer buf=little(n);
        while(buf.hasRemaining()){
            if(file.read(buf,offset+buf.position())<=0)throw new EOFException();
        }
        buf.flip();return buf;
    }
    Wave(FileChannel file)throws IOException{
        this.file=file;
        ByteBuffer top=read(0,12);
        if(top.getInt(0)!=0x46464952||top.getInt(8)!=0x45564157)throw new IOException("不是 RIFF WAV");
        ByteBuffer fmt=null;
        long end=file.size(),at=12;
        for(int i=0;i<2048&&at+8<=end;i++){
            ByteBuffer chunk=read(at,8);
            long len=chunk.getInt(4)&0xffffffffL;
            at+=8;
            if(chunk.getInt(0)==0x20746d66&&len>=16&&len<=4096)fmt=read(at,(int)len);
            if(chunk.getInt(0)==0x61746164&&fmt!=null){
                int type=fmt.getShort(0)&65535;
                if(type==65534&&fmt.capacity()>=40)type=fmt.getShort(24)&65535;
                rate=fmt.getInt(4);channels=fmt.getShort(2);bits=fmt.getShort(14);align=fmt.getShort(12);
                if(type!=1||rate<1||rate>768000||channels<1||channels>8||bits<8||bits>32||bits%8!=0||align!=channels*(bits/8))throw new IOException("不支援此 WAV 編碼");
                format=fmt.array();data=at;frames=Math.min(len,end-at)/align;
                if(frames==0)throw new EOFException();
                return;
            }
            at+=len+(len&1);
        }
        throw new IOException("無音訊區段");
    }
    long sample(long frame){return frame<0?frames:(frame*rate+37)/75;}
    final class Part {
        final byte[] header;
        final long first,size;
        Part(long from,long to)throws IOException{
            long a=sample(from),b=sample(to);
            if(a>=b||a<0||b>frames)throw new IOException("CUE 時間超出音檔");
            first=data+a*align;
            long bytes=(b-a)*align;
            ByteBuffer buf=little(28+format.length);
            size=buf.capacity()+bytes;
            buf.putInt(0x46464952).putInt((int)(size-8)).putInt(0x45564157)
               .putInt(0x20746d66).putInt(format.length).put(format)
               .putInt(0x61746164).putInt((int)bytes);
            header=buf.array();
        }
        int readAt(long position,byte[] buf,int offset,int count)throws IOException{
            if(count==0)return 0;
            if(position<0||position>=size)return -1;
            int n=(int)Math.min(count,size-position);
            int h=(int)Math.min(n,Math.max(0L,header.length-position));
            if(h>0)System.arraycopy(header,(int)position,buf,offset,h);
            if(n==h)return n;
            int r=file.read(ByteBuffer.wrap(buf,offset+h,n-h),first+position+h-header.length);
            if(r<=0)throw new EOFException("USB 已移除");
            return h+r;
        }
    }
}
