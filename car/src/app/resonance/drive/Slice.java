package app.resonance.drive;

import android.media.MediaDataSource;
import android.os.ParcelFileDescriptor;
import java.io.*;

final class Slice extends MediaDataSource{
    private final FileInputStream stream;
    private final Wave.Part part;
    Slice(ParcelFileDescriptor fd,long from,long to)throws IOException{
        stream=new ParcelFileDescriptor.AutoCloseInputStream(fd);
        try{part=new Wave(stream.getChannel()).new Part(from,to);}
        catch(IOException | RuntimeException e){stream.close();throw e;}
    }
    public synchronized int readAt(long position,byte[] buffer,int offset,int size)throws IOException{
        return part.readAt(position,buffer,offset,size);
    }
    public long getSize(){return part.size;}
    public synchronized void close()throws IOException{stream.close();}
}
